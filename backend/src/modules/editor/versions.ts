import { and, desc, eq, gt, inArray, max, sql } from 'drizzle-orm';
import {
  AppError,
  ArchitectureDoc,
  GraphVersionOrigin,
  InputOrigins,
  Issue,
  type InputOrigins as InputOriginsType,
  type ListVersionsResponse,
  type PreviewSpans,
  type ProjectHead,
  type SaveVersionRequest,
  type SavedVersion,
  type SetHeadRequest,
  type SetHeadResponse,
  type VersionDetail,
  type VersionDiff,
  type VersionListItem,
  type VersionState,
} from '@systemcraft/domain';
import { z } from 'zod';
import type { Db, Tx } from '@systemcraft/db';
import {
  engineRuns,
  graphVersions,
  projects,
  requirementRevisions,
  traceSpans,
} from '@systemcraft/db/schema';
import { newId } from '../../core/ids.js';
import { readableScopes, type Access } from '../identity/index.js';
import type { Log, ServiceDeps } from '../../core/context.js';
import { diffDocs } from './diff.js';
import { docHashOf } from '../../core/hash.js';
import { findWritableProject, projectNotFound } from '../identity/index.js';
import {
  assertSnapshotLoaded,
  fillRunCache,
  findRun,
  resolveRun,
  storeRun,
  type Resolution,
  type RunRow,
} from '../engine/index.js';

// Module 01 §2.4 and CONTRACTS §5.5: the engine work happens before the transaction; the transaction takes the project row lock, checks the
// parent, stores the run, the version, the head and the browser's preview spans, so a 201 means all of them are durable.

export type VersionInsert = {
  projectId: string;
  parentId: string | null;
  doc: ArchitectureDoc;
  inputOrigins: InputOriginsType;
  requirementRev: number | null;
  changeSummary: string | null;
  resolution: Resolution;
};

export type InsertedVersion = { versionId: string; docHash: string; run: RunRow | null };

type RunLink = { id: string; resultHash: string } | null;

const versionNotFound = () => new AppError('E_NOT_FOUND', 'Version not found');

function stateOf(inputHash: string | null, run: RunLink): VersionState {
  if (inputHash === null) {
    return 'invalid';
  }
  return run === null ? 'pending' : 'verified';
}

export async function insertVersion(tx: Tx, version: VersionInsert): Promise<InsertedVersion> {
  const { resolution } = version;
  let run: RunRow | null = null;
  if (resolution.state === 'valid') {
    run =
      resolution.computed === null
        ? (resolution.stored ?? (await findRun(tx, version.projectId, resolution.inputHash)))
        : await storeRun(tx, version.projectId, resolution.inputHash, resolution.computed);
  }
  const versionId = newId('version');
  const docHash = docHashOf(version.doc);
  await tx.insert(graphVersions).values({
    id: versionId,
    projectId: version.projectId,
    parentId: version.parentId,
    doc: version.doc,
    docHash,
    issues: resolution.issues,
    inputHash: resolution.state === 'valid' ? resolution.inputHash : null,
    runId: run?.id ?? null,
    inputOrigins: version.inputOrigins,
    requirementRev: version.requirementRev,
    origin: 'user',
    changeSummary: version.changeSummary,
    jobId: null,
  });
  return { versionId, docHash, run };
}

export function savedVersionOf(
  inserted: InsertedVersion,
  resolution: Resolution,
  clientRev: number | undefined,
): SavedVersion {
  const base = {
    versionId: inserted.versionId,
    docHash: inserted.docHash,
    issues: resolution.issues,
    ...(clientRev === undefined ? {} : { clientRev }),
  };
  if (resolution.state === 'invalid') {
    return { ...base, state: 'invalid', inputHash: null, runId: null, resultHash: null };
  }
  if (inserted.run !== null) {
    return {
      ...base,
      state: 'verified',
      inputHash: resolution.inputHash,
      runId: inserted.run.id,
      resultHash: inserted.run.resultHash,
    };
  }
  return {
    ...base,
    state: 'pending',
    inputHash: resolution.inputHash,
    runId: null,
    resultHash: null,
    runError: resolution.runError ?? 'E_UNAVAILABLE',
  };
}

type Canonical = { inputHash: string | null; resultHash: string | null };

/** Stores the browser's preview evaluations and any gap; returns the preview–canonical mismatch count. */
async function storePreviewSpans(
  tx: Tx,
  projectId: string,
  traceId: string,
  batch: PreviewSpans,
  canonical: Canonical,
): Promise<number> {
  const [last] = await tx
    .select({ seq: max(traceSpans.previewSeq) })
    .from(traceSpans)
    .where(
      and(
        eq(traceSpans.projectId, projectId),
        eq(traceSpans.editorSessionId, batch.editorSessionId),
      ),
    );
  const lastSeq = last?.seq ?? null;
  let mismatches = 0;
  const rows = batch.spans.map((span) => {
    const mismatch =
      canonical.resultHash !== null &&
      span.inputHash === canonical.inputHash &&
      span.resultHash !== canonical.resultHash;
    if (mismatch) {
      mismatches += 1;
    }
    const startedAt = new Date(span.startedAt);
    return {
      id: newId('span'),
      projectId,
      traceId,
      kind: 'engine',
      name: 'preview.evaluate',
      startedAt,
      endedAt: new Date(startedAt.getTime() + span.durationMs),
      status: 'ok',
      attrs: {
        site: 'browser',
        inputHash: span.inputHash,
        resultHash: span.resultHash,
        durationMs: span.durationMs,
        ...(mismatch ? { mismatch: true } : {}),
      },
      editorSessionId: batch.editorSessionId,
      previewSeq: span.seq,
    };
  });
  if (rows.length > 0) {
    await tx.insert(traceSpans).values(rows).onConflictDoNothing();
  }
  const skipped = lastSeq !== null && batch.fromSeq > lastSeq + 1 ? batch.fromSeq - lastSeq - 1 : 0;
  const notRecorded = batch.dropped + skipped;
  if (notRecorded > 0) {
    await tx.insert(traceSpans).values({
      id: newId('span'),
      projectId,
      traceId,
      kind: 'engine',
      name: 'preview.gap',
      startedAt: sql`now()`,
      endedAt: sql`now()`,
      status: 'error',
      attrs: {
        site: 'browser',
        gap: 'preview_spans_not_recorded',
        count: notRecorded,
        dropped: batch.dropped,
        fromSeq: batch.fromSeq,
        lastStoredSeq: lastSeq,
      },
      editorSessionId: batch.editorSessionId,
      previewSeq: null,
    });
  }
  return mismatches;
}

export async function saveVersion(
  deps: ServiceDeps,
  log: Log,
  access: Access,
  context: { projectId: string; traceId: string },
  request: SaveVersionRequest,
): Promise<SavedVersion> {
  const { projectId } = context;
  // Checked before the engine runs, so a foreign or unknown project costs no evaluation.
  await findWritableProject(deps.db, projectId, access);
  assertSnapshotLoaded(request.doc, deps, '/doc/settings/pricingSnapshotId');
  const resolution = await resolveRun(deps, log, projectId, { doc: request.doc });
  const { inserted, mismatches } = await deps.db.transaction(async (tx) => {
    const project = await findWritableProject(tx, projectId, access, { lock: true });
    if (project.headVersionId !== request.parentId) {
      throw new AppError(
        'E_STALE_PARENT',
        `Head moved to ${project.headVersionId ?? 'nothing'}; reload and replay your edits.`,
        {
          details: [
            { field: '/parentId', expected: project.headVersionId, actual: request.parentId },
          ],
        },
      );
    }
    const version = await insertVersion(tx, {
      projectId,
      parentId: request.parentId,
      doc: request.doc,
      inputOrigins: request.inputOrigins,
      requirementRev: project.requirementRev,
      changeSummary: request.changeSummary ?? null,
      resolution,
    });
    await tx
      .update(projects)
      .set({ headVersionId: version.versionId, updatedAt: sql`now()` })
      .where(eq(projects.id, projectId));
    const canonical = {
      inputHash: resolution.state === 'valid' ? resolution.inputHash : null,
      resultHash: version.run?.resultHash ?? null,
    };
    const count =
      request.previewSpans === undefined
        ? 0
        : await storePreviewSpans(tx, projectId, context.traceId, request.previewSpans, canonical);
    return { inserted: version, mismatches: count };
  });
  if (mismatches > 0) {
    log.warn(
      { projectId, versionId: inserted.versionId, mismatches },
      'preview and canonical results differ',
    );
  }
  return savedVersionOf(inserted, resolution, request.clientRev);
}

const runLinkColumns = { id: engineRuns.id, resultHash: engineRuns.resultHash };
const runJoin = and(
  eq(engineRuns.projectId, graphVersions.projectId),
  eq(engineRuns.inputHash, graphVersions.inputHash),
);

export async function listVersions(
  db: Db,
  access: Access,
  projectId: string,
  query: { before?: string | undefined; limit: number },
): Promise<ListVersionsResponse> {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), inArray(projects.accessScope, readableScopes(access))));
  if (project === undefined) {
    throw projectNotFound();
  }
  if (query.before !== undefined) {
    const [anchor] = await db
      .select({ id: graphVersions.id })
      .from(graphVersions)
      .where(and(eq(graphVersions.id, query.before), eq(graphVersions.projectId, projectId)));
    if (anchor === undefined) {
      throw new AppError('E_BAD_REQUEST', 'Unknown cursor', { details: [{ field: '/before' }] });
    }
  }
  const rows = await db
    .select({ version: graphVersions, run: runLinkColumns })
    .from(graphVersions)
    .leftJoin(engineRuns, runJoin)
    .where(
      and(
        eq(graphVersions.projectId, projectId),
        query.before === undefined
          ? undefined
          : sql`(${graphVersions.createdAt}, ${graphVersions.id}) < (SELECT created_at, id FROM graph_versions WHERE id = ${query.before})`,
      ),
    )
    .orderBy(desc(graphVersions.createdAt), desc(graphVersions.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const versions = page.map(({ version, run }): VersionListItem => {
    const state = stateOf(version.inputHash, run);
    return {
      versionId: version.id,
      parentId: version.parentId,
      origin: GraphVersionOrigin.parse(version.origin),
      state,
      runId: run?.id ?? null,
      changeSummary: version.changeSummary,
      jobId: version.jobId,
      createdAt: version.createdAt.toISOString(),
    };
  });
  const last = page.at(-1);
  return {
    versions,
    next: rows.length > query.limit && last !== undefined ? last.version.id : null,
  };
}

async function findReadableVersion(db: Db, access: Access, versionId: string) {
  const [row] = await db
    .select({ version: graphVersions, run: runLinkColumns })
    .from(graphVersions)
    .innerJoin(projects, eq(projects.id, graphVersions.projectId))
    .leftJoin(engineRuns, runJoin)
    .where(
      and(eq(graphVersions.id, versionId), inArray(projects.accessScope, readableScopes(access))),
    );
  if (row === undefined) {
    throw versionNotFound();
  }
  const { version, run } = row;
  if (run !== null && version.inputHash !== null && version.runId !== run.id) {
    await fillRunCache(db, version.projectId, version.inputHash, run.id);
  }
  return row;
}

export async function getVersion(
  db: Db,
  access: Access,
  versionId: string,
): Promise<VersionDetail> {
  const { version, run } = await findReadableVersion(db, access, versionId);
  return {
    versionId: version.id,
    projectId: version.projectId,
    parentId: version.parentId,
    origin: GraphVersionOrigin.parse(version.origin),
    doc: ArchitectureDoc.parse(version.doc),
    docHash: version.docHash,
    inputOrigins: InputOrigins.parse(version.inputOrigins),
    requirementRev: version.requirementRev,
    issues: z.array(Issue).parse(version.issues),
    state: stateOf(version.inputHash, run),
    inputHash: version.inputHash,
    runId: run?.id ?? null,
    resultHash: run?.resultHash ?? null,
    jobId: version.jobId,
    createdAt: version.createdAt.toISOString(),
  };
}

export async function diffVersions(
  db: Db,
  access: Access,
  a: string,
  b: string,
): Promise<VersionDiff> {
  const from = await findReadableVersion(db, access, a);
  const to = await findReadableVersion(db, access, b);
  if (from.version.projectId !== to.version.projectId) {
    throw versionNotFound();
  }
  return diffDocs(
    a,
    ArchitectureDoc.parse(from.version.doc),
    b,
    ArchitectureDoc.parse(to.version.doc),
  );
}

export async function resolveHead(
  db: Db,
  projectId: string,
  headVersionId: string,
): Promise<ProjectHead> {
  const [row] = await db
    .select({ version: graphVersions, run: runLinkColumns })
    .from(graphVersions)
    .leftJoin(engineRuns, runJoin)
    .where(and(eq(graphVersions.id, headVersionId), eq(graphVersions.projectId, projectId)));
  if (row === undefined) {
    throw new Error(`project ${projectId} head ${headVersionId} is missing`);
  }
  const { version, run } = row;
  return {
    versionId: version.id,
    state: stateOf(version.inputHash, run),
    runId: run?.id ?? null,
    resultHash: run?.resultHash ?? null,
    origin: GraphVersionOrigin.parse(version.origin),
    createdAt: version.createdAt.toISOString(),
  };
}

const KEPT_REQUIREMENT_NOTICE =
  'The requirement was edited after the version you left, so it was kept; edit it again to change it.';

export async function setHead(
  db: Db,
  access: Access,
  projectId: string,
  request: SetHeadRequest,
): Promise<SetHeadResponse> {
  return db.transaction(async (tx) => {
    const project = await findWritableProject(tx, projectId, access, { lock: true });
    if (project.headVersionId !== request.expectedHeadVersionId) {
      throw new AppError(
        'E_HEAD_CHANGED',
        `Head moved to ${project.headVersionId ?? 'nothing'}; reload first.`,
        {
          details: [
            {
              field: '/expectedHeadVersionId',
              expected: project.headVersionId,
              actual: request.expectedHeadVersionId,
            },
          ],
        },
      );
    }
    const [target] = await tx
      .select({ id: graphVersions.id, requirementRev: graphVersions.requirementRev })
      .from(graphVersions)
      .where(and(eq(graphVersions.id, request.versionId), eq(graphVersions.projectId, projectId)));
    if (target === undefined) {
      throw versionNotFound();
    }
    // A user requirement edit after the version being left wins over the requirement the target recorded.
    const [userEdit] = await tx
      .select({ rev: requirementRevisions.rev })
      .from(requirementRevisions)
      .where(
        and(
          eq(requirementRevisions.projectId, projectId),
          eq(requirementRevisions.source, 'user'),
          gt(
            requirementRevisions.createdAt,
            sql`(SELECT created_at FROM graph_versions WHERE id = ${project.headVersionId})`,
          ),
        ),
      )
      .limit(1);
    const keep = userEdit !== undefined && project.requirementRev !== target.requirementRev;
    const requirementRev = keep ? project.requirementRev : target.requirementRev;
    await tx
      .update(projects)
      .set({ headVersionId: target.id, requirementRev, updatedAt: sql`now()` })
      .where(eq(projects.id, projectId));
    return {
      headVersionId: target.id,
      requirementRev,
      ...(keep ? { notice: KEPT_REQUIREMENT_NOTICE } : {}),
    };
  });
}
