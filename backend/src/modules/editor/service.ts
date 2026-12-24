import { type Executor, schema } from '@systemcraft/db';
import {
  type AiVersionOrigin,
  AppError,
  type ArchitectureDoc,
  type CoverageReport,
  hashCanonical,
  type InputOrigins,
  type Issue,
  type PreviewSpans,
  type RequirementSpec,
  type SavedVersion,
  type TraitId,
  type ValidResult,
  type VersionState,
} from '@systemcraft/domain';
import { and, eq } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { storePreviewSpans } from './previewSpans.js';
import type { RunService } from '#modules/engine/index.js';
import type { TenantDb } from '#modules/identity/index.js';

const { engineRuns, graphVersions, projects, requirementRevisions } = schema;

// Module 04 version saves (CONTRACTS §5.5, flow F2): validation, canonicalisation and evaluation (or the
// canonical-run lookup) run first and outside any lock; then one transaction locks the project row, checks
// parent = head, stores the run, inserts the version and moves the head. Every database step runs in the
// request's tenant transaction (module 06 IAM-06); the evaluation runs between them.

export type Evaluated =
  | { state: 'invalid'; docHash: string; issues: Issue[] }
  | {
      state: 'pending';
      docHash: string;
      issues: Issue[];
      inputHash: string;
      runError: 'E_ENGINE_TIMEOUT' | 'E_UNAVAILABLE';
    }
  | {
      state: 'verified';
      docHash: string;
      issues: Issue[];
      inputHash: string;
      out?: { result: ValidResult; durationMs: number };
    };

/**
 * Module 10's policy checks as the editor uses them (KNW-09). The composition root injects them, so the editor never
 * imports the knowledge module; without them (tests, tools) saves store no findings and coverage is null.
 */
export interface VersionChecks {
  /** After a verified version's transaction commits: store its G5 findings. Never throws. */
  afterVerified(tenant: TenantDb, projectId: string, versionId: string): Promise<void>;
  /** G4 coverage of a version against the project's current requirement; null without one or when not verified. */
  coverage(tx: Executor, projectId: string, versionId: string): Promise<CoverageReport | null>;
}

export interface VersionRowState {
  state: VersionState;
  runId: string | null;
  resultHash: string | null;
}

/** State is resolved through the input hash at read time: a later run verifies a pending version. */
export function resolveState(
  inputHash: string | null,
  run: { id: string; resultHash: string } | null,
): VersionRowState {
  if (inputHash === null) return { state: 'invalid', runId: null, resultHash: null };
  if (!run) return { state: 'pending', runId: null, resultHash: null };
  return { state: 'verified', runId: run.id, resultHash: run.resultHash };
}

export const runJoin = and(
  eq(engineRuns.projectId, graphVersions.projectId),
  eq(engineRuns.inputHash, graphVersions.inputHash),
);

export function createVersionService(runs: RunService, checks?: VersionChecks) {
  async function evaluateDoc(
    tenant: TenantDb,
    projectId: string | null,
    doc: ArchitectureDoc,
  ): Promise<Evaluated> {
    const docHash = hashCanonical(doc);
    const input = { doc };
    const issues = runs.validate(input);
    if (issues.some((i) => i.severity === 'error')) return { state: 'invalid', docHash, issues };
    const inputHash = runs.inputHash(input);
    if (projectId && (await tenant((tx) => runs.find(tx, projectId, inputHash))))
      return { state: 'verified', docHash, issues, inputHash };
    try {
      const out = await runs.compute(input);
      if (!out.result.valid) return { state: 'invalid', docHash, issues: out.result.issues };
      return {
        state: 'verified',
        docHash,
        issues,
        inputHash,
        out: { result: out.result, durationMs: out.durationMs },
      };
    } catch (error) {
      // The user's edit is never lost to an engine failure: any failure saves the version as pending,
      // and a later run for the same input verifies it (A§12.2).
      const runError =
        error instanceof AppError && error.code === 'E_ENGINE_TIMEOUT'
          ? 'E_ENGINE_TIMEOUT'
          : 'E_UNAVAILABLE';
      return { state: 'pending', docHash, issues, inputHash, runError };
    }
  }

  /** Inside the transaction: store the run (if computed), insert the version and move the head. */
  async function insertVersion(
    tx: Executor,
    projectId: string,
    parentId: string | null,
    doc: ArchitectureDoc,
    inputOrigins: InputOrigins,
    evaluated: Evaluated,
    meta: {
      /** AI origins come from an applied proposal (CONTRACTS §5.8 apply rule 4). */
      origin: 'user' | 'import' | AiVersionOrigin;
      jobId?: string;
      changeSummary?: string;
      clientRev?: number;
      now: Date;
      /** The project's requirement revision when the version is created (CONTRACTS §5.5). */
      requirementRev: number | null;
    },
  ): Promise<SavedVersion> {
    let run: { runId: string; resultHash: string } | undefined;
    if (evaluated.state === 'verified') {
      run = evaluated.out
        ? (await runs.store(tx, projectId, { doc }, evaluated.out)).run
        : await runs.find(tx, projectId, evaluated.inputHash);
    }
    const versionId = newId('ver');
    const inputHash = evaluated.state === 'invalid' ? null : evaluated.inputHash;
    await tx.insert(graphVersions).values({
      id: versionId,
      projectId,
      parentId,
      doc,
      docHash: evaluated.docHash,
      issues: evaluated.issues,
      inputHash,
      runId: run?.runId ?? null,
      inputOrigins,
      requirementRev: meta.requirementRev,
      origin: meta.origin,
      jobId: meta.jobId ?? null,
      changeSummary: meta.changeSummary ?? null,
      createdAt: meta.now,
    });
    await tx
      .update(projects)
      .set({ headVersionId: versionId, updatedAt: meta.now })
      .where(eq(projects.id, projectId));
    const base = {
      versionId,
      docHash: evaluated.docHash,
      issues: evaluated.issues,
      ...(meta.clientRev === undefined ? {} : { clientRev: meta.clientRev }),
    };
    if (evaluated.state === 'invalid')
      return { ...base, state: 'invalid', inputHash: null, runId: null, resultHash: null };
    if (evaluated.state === 'pending' || !run) {
      return {
        ...base,
        state: 'pending',
        inputHash: evaluated.inputHash,
        runId: null,
        resultHash: null,
        runError: evaluated.state === 'pending' ? evaluated.runError : 'E_UNAVAILABLE',
      };
    }
    return {
      ...base,
      state: 'verified',
      inputHash: evaluated.inputHash,
      runId: run.runId,
      resultHash: run.resultHash,
    };
  }

  /** Module 10's checks for a version that is now committed; only a verified version has any. */
  async function checked(tenant: TenantDb, projectId: string, saved: SavedVersion) {
    if (checks && saved.state === 'verified') {
      await checks.afterVerified(tenant, projectId, saved.versionId);
    }
    return saved;
  }

  return {
    evaluateDoc,
    insertVersion,
    checked,
    /** G4 coverage of a version (module 10), or null when the checks are not wired in. */
    coverage: (tx: Executor, projectId: string, versionId: string) =>
      checks ? checks.coverage(tx, projectId, versionId) : Promise.resolve(null),

    /**
     * A new project in the caller's active workspace, created by them, with its first version. A sample copy also
     * carries the sample's confirmed requirement as revision 1 (module 10 §2.9, `source: 'sample'`).
     */
    async createProject(
      tenant: TenantDb,
      ctx: RequestContext,
      name: string,
      doc: ArchitectureDoc,
      inputOrigins: InputOrigins,
      origin: 'user' | 'import',
      evaluatedDoc?: Evaluated,
      requirement?: { spec: RequirementSpec; traits: TraitId[] },
    ) {
      const evaluated = evaluatedDoc ?? (await evaluateDoc(tenant, null, doc));
      const now = new Date();
      const projectId = newId('prj');
      const workspaceId = ctx.workspace.id;
      const created = await tenant(async (tx) => {
        await tx.insert(projects).values({
          id: projectId,
          workspaceId,
          createdBy: ctx.actor.userId,
          name,
          requirementRev: requirement ? 1 : null,
          requirementRevSeq: requirement ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        });
        if (requirement) {
          await tx.insert(requirementRevisions).values({
            projectId,
            rev: 1,
            spec: requirement.spec,
            traits: requirement.traits,
            source: 'sample',
            confirmed: true,
            createdAt: now,
          });
        }
        const version = await insertVersion(tx, projectId, null, doc, inputOrigins, evaluated, {
          origin,
          now,
          requirementRev: requirement ? 1 : null,
        });
        return {
          project: {
            projectId,
            name,
            workspaceId,
            headVersionId: version.versionId,
            createdAt: now.toISOString(),
          },
          version,
        };
      });
      await checked(tenant, projectId, created.version);
      return created;
    },

    async saveVersion(
      tenant: TenantDb,
      projectId: string,
      body: {
        parentId: string | null;
        clientRev: number;
        doc: ArchitectureDoc;
        inputOrigins: InputOrigins;
        changeSummary?: string;
        previewSpans?: PreviewSpans;
      },
      /** Called with the count of preview–canonical hash mismatches in the batch (target: zero). */
      onPreviewMismatch?: (mismatches: number) => void,
    ): Promise<SavedVersion> {
      const evaluated = await evaluateDoc(tenant, projectId, body.doc);
      const saved = await tenant(async (tx) => {
        const [project] = await tx
          .select({ head: projects.headVersionId, requirementRev: projects.requirementRev })
          .from(projects)
          .where(eq(projects.id, projectId))
          .for('update');
        if (!project) throw new AppError('E_NOT_FOUND', 'No such project.');
        if (project.head !== body.parentId) {
          throw new AppError(
            'E_STALE_PARENT',
            `Head moved to ${project.head ?? 'none'}; reload and replay your edits.`,
            {
              details: [{ field: '/parentId', expected: project.head, actual: body.parentId }],
            },
          );
        }
        const now = new Date();
        const version = await insertVersion(
          tx,
          projectId,
          body.parentId,
          body.doc,
          body.inputOrigins,
          evaluated,
          {
            origin: 'user',
            changeSummary: body.changeSummary,
            clientRev: body.clientRev,
            now,
            requirementRev: project.requirementRev,
          },
        );
        // Durable before acknowledged: the spans commit with the version (CONTRACTS §5.5).
        if (body.previewSpans) {
          const canonical =
            version.state === 'verified'
              ? { inputHash: version.inputHash, resultHash: version.resultHash }
              : null;
          const stored = await storePreviewSpans(tx, projectId, body.previewSpans, canonical, now);
          if (stored.mismatches > 0) onPreviewMismatch?.(stored.mismatches);
        }
        return version;
      });
      return checked(tenant, projectId, saved);
    },

    /** Adds an evaluated import as the new head of an existing project (CONTRACTS §5.11). */
    async appendImport(
      tenant: TenantDb,
      projectId: string,
      doc: ArchitectureDoc,
      inputOrigins: InputOrigins,
      evaluated: Evaluated,
    ): Promise<SavedVersion> {
      const saved = await tenant(async (tx) => {
        const [project] = await tx
          .select({ head: projects.headVersionId, requirementRev: projects.requirementRev })
          .from(projects)
          .where(eq(projects.id, projectId))
          .for('update');
        if (!project) throw new AppError('E_NOT_FOUND', 'No such project.');
        return insertVersion(tx, projectId, project.head, doc, inputOrigins, evaluated, {
          origin: 'import',
          changeSummary: 'Imported from a file',
          now: new Date(),
          requirementRev: project.requirementRev,
        });
      });
      return checked(tenant, projectId, saved);
    },
  };
}

export type VersionService = ReturnType<typeof createVersionService>;
