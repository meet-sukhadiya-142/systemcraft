import { schema, type Tx, withTenant } from '@systemcraft/db';
import {
  advisorMessageSchema,
  AppError,
  type ArchitectureDoc,
  type Bundles,
  type ComputedFinding,
  computedFindingSchema,
  type EngineInput,
  type EnginePort,
  type Finding,
  findingSchema,
  hashCanonical,
  candidateEventSchema,
  type Knowledge,
  type PolicyContext,
  type PipelineDeps,
  type PipelineStore,
  type ScenarioPort,
  type SpanFactory,
} from '@systemcraft/domain';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { newId } from '#core/ids.js';
import type { RunService } from '#modules/engine/index.js';
import type { TenantDb } from '#modules/identity/index.js';
import type { ScenarioService, SearchService } from '#modules/scenarios/index.js';
import {
  createCheckpointStore,
  saveCheckpoint,
  searchEvaluationsLeft,
  takeSearchEvaluations,
} from './checkpoint.js';
import { scheduleAlternatives } from './follow-ups.js';
import { createJobLlm, type JobLlmDeps } from './llm-port.js';
import { knowledgePort, storedPolicyDigest } from './policy.js';
import type { Own } from './types.js';
import { SYNC_SPAN_KINDS, type SpanWriter } from './tracing/span.js';

const {
  advisorMessages,
  advisorThreads,
  candidateEvals,
  engineRuns,
  findings,
  jobs,
  proposals,
  reports,
} = schema;

// Module 08 §2.3 "PipelineDeps adapter" (CONTRACTS §8, findings N3 and 13): the ports are built per job and
// every write they make is fenced to the attempt that owns it. The knowledge port (module 10) reads the approved
// bundle with predicates bound to the job's policy, and the scenario port is the service behind the §5.7 routes. The
// optimiser port is module 12's search service bound to the job.

export interface JobFacts {
  jobId: string;
  projectId: string;
  workspaceId: string;
  kind: string;
  attempt: number;
  traceId: string;
  tags: readonly string[];
  /** The job's settings snapshot (its `ai.effort` picks the routes it may use). */
  config: Readonly<Record<string, unknown>>;
  /** KEY-03: the key the job was pinned to at admission. */
  keySource?: 'platform' | 'workspace';
  credentialId?: string | null;
  versionId: string | null;
  requirementRev: number | null;
  basisId: string | null;
  clientRev: number | null;
  baseVersionId: string | null;
  baselineRunId: string | null;
  destinationHeadId: string | null;
  proposalId: string | null;
  /** The job's effective policy (module 10): built from its requirement revision, or its proposal's stored one. */
  policy: PolicyContext;
  /** The job a `continue` job resumes. */
  resumeOf: string | null;
  /** No LLM transport retry starts after this (module 09). */
  attemptDeadline?: Date | null;
}

export interface DepsServices extends Omit<JobLlmDeps, 'own' | 'job' | 'signal'> {
  runs: RunService;
  scenarios: ScenarioService;
  search: SearchService;
  bundles: Bundles;
  /** The approved knowledge bundle (module 10). */
  knowledge: Knowledge;
  spans: SpanWriter;
}

export function buildDeps(
  services: DepsServices,
  job: JobFacts,
  own: Own,
  /** `hard` ends the attempt; `soft` asks it to wrap up. */
  signals: { hard: AbortSignal; soft: AbortSignal },
  isStale: () => boolean,
): PipelineDeps {
  const { db, runs, spans } = services;
  const ownedTx: TenantDb = (fn) => own((o) => fn(o.tx));
  const read: TenantDb = (fn) => withTenant(db, job.workspaceId, fn);

  const span: SpanFactory = {
    async start(kind, name, attrs = {}, parentId) {
      const spanId = newId('spn');
      const startedAt = new Date();
      const row = {
        id: spanId,
        projectId: job.projectId,
        traceId: job.traceId,
        parentId: parentId ?? null,
        jobId: job.jobId,
        attempt: job.attempt,
        kind,
        name: name.slice(0, 120),
        startedAt,
        attrs,
      };
      if (SYNC_SPAN_KINDS.has(kind)) {
        await own((o) => spans.insertOpen(o.tx, { ...row, status: 'open' }));
        return {
          spanId,
          end: (status, endAttrs) =>
            own((o) => spans.end(o.tx, spanId, status, { ...attrs, ...endAttrs })),
        };
      }
      return {
        spanId,
        end: async (status, endAttrs) => {
          // A stale attempt records nothing more, not even buffered evidence.
          if (isStale()) return;
          spans.buffer(job.workspaceId, {
            ...row,
            status,
            endedAt: new Date(),
            attrs: { ...attrs, ...endAttrs },
          });
        },
      };
    },
  };

  const engineSpan = (
    name: string,
    startedAt: Date,
    status: 'ok' | 'error',
    attrs: Record<string, string | number | boolean | null>,
  ) => {
    if (isStale()) return;
    spans.buffer(job.workspaceId, {
      id: newId('spn'),
      projectId: job.projectId,
      traceId: job.traceId,
      parentId: null,
      jobId: job.jobId,
      attempt: job.attempt,
      kind: 'engine',
      name,
      startedAt,
      endedAt: new Date(),
      status,
      attrs,
    });
  };

  const engine: EnginePort = {
    async run(input: EngineInput) {
      const startedAt = new Date();
      const outcome = await runs.run(ownedTx, job.projectId, input);
      if (outcome.kind === 'invalid') {
        engineSpan('evaluate', startedAt, 'error', { issues: outcome.issues.length });
        return { ok: false, issues: outcome.issues };
      }
      const { run, result } = outcome;
      await own((o) =>
        o.append('engine_run', {
          runId: run.runId,
          inputHash: result.inputHash,
          resultHash: run.resultHash,
          verdict: result.verdict.overall,
          totalMicroUsd: result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null,
        }),
      );
      engineSpan('evaluate', startedAt, 'ok', { runId: run.runId, cached: outcome.cached });
      return {
        ok: true,
        run: { runId: run.runId, inputHash: result.inputHash, resultHash: run.resultHash, result },
      };
    },
    validate: async (doc: ArchitectureDoc) => runs.validate({ doc }),
    async explain(runId, pointer) {
      const stored = await this.getRun(runId);
      const derivations = stored.result.derivations;
      return Object.hasOwn(derivations, pointer) ? (derivations[pointer] ?? null) : null;
    },
    async getRun(runId) {
      const run = await read((tx) => runs.get(tx, runId));
      if (run.projectId !== job.projectId) throw new AppError('E_NOT_FOUND', 'No such run.');
      return { runId: run.runId, input: run.input, result: run.result, durationMs: run.durationMs };
    },
  };

  const scenarios: ScenarioPort = {
    async run(request) {
      const startedAt = new Date();
      const name = `scenario ${request.kind}`;
      try {
        const set = await services.scenarios.run(ownedTx, job.projectId, request, job.policy);
        engineSpan(name, startedAt, 'ok', {
          scenarioSetId: set.scenarioSetId,
          options: set.options.length,
        });
        return set;
      } catch (error) {
        engineSpan(name, startedAt, 'error', {
          code: error instanceof AppError ? error.code : 'E_INTERNAL',
        });
        throw error;
      }
    },
    async get(scenarioSetId) {
      const set = await read((tx) => services.scenarios.get(tx, scenarioSetId));
      if (set.projectId !== job.projectId) {
        throw new AppError('E_NOT_FOUND', 'No such scenario set.');
      }
      return set;
    },
  };

  /**
   * What people decided about a finding of an earlier review: the same question about the same components stays
   * dismissed or done, unless the new review finds it more serious. The newest decision counts.
   */
  async function earlierDecisions(tx: Tx) {
    const rows = await tx
      .select({
        item: findings.item,
        nodeIds: findings.nodeIds,
        severity: findings.severity,
        status: findings.status,
      })
      .from(findings)
      .innerJoin(jobs, eq(jobs.id, findings.jobId))
      .where(and(eq(findings.projectId, job.projectId), eq(findings.source, 'reviewer')))
      .orderBy(desc(jobs.createdAt));
    const keyOf = (f: { item: string; nodeIds: readonly string[] }) =>
      `${f.item}:${[...f.nodeIds].sort().join()}`;
    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!latest.has(keyOf(row))) latest.set(keyOf(row), row);
    const rank: Record<string, number> = { info: 0, warn: 1, error: 2 };
    return (f: ComputedFinding): 'open' | 'dismissed' | 'fixed' => {
      const before = latest.get(keyOf(f));
      if (!before || (rank[f.severity] ?? 0) > (rank[before.severity] ?? 0)) return 'open';
      return before.status === 'dismissed' || before.status === 'fixed' ? before.status : 'open';
    };
  }

  const store: PipelineStore = {
    async saveCandidate(event) {
      const parsed = candidateEventSchema.safeParse(event);
      if (!parsed.success) throw new AppError('E_INTERNAL', 'A candidate event failed validation.');
      const c = parsed.data;
      await own(async (o) => {
        await o.tx
          .insert(candidateEvals)
          .values({
            id: c.candidateId,
            jobId: job.jobId,
            source: c.source,
            baseVersionId: job.baseVersionId,
            baselineRunId: job.baselineRunId ?? '',
            branchId: c.position?.branchId ?? null,
            positionIndex: c.position?.index ?? null,
            // Switch IDs of the declared scope, which holds the moves themselves.
            moves: c.switchesOn,
            sizingPatch: c.sizing,
            inputHash: c.inputHash,
            resultHash: c.resultHash ?? null,
            verdict: c.verdict ?? null,
            costMicroUsd: c.costMicroUsd === undefined ? null : BigInt(c.costMicroUsd),
            decision: c.decision,
            reasonCode: c.reasonCode,
            reason: c.evidence ?? null,
          })
          .onConflictDoNothing();
        await o.append('candidate', c);
      });
    },

    async saveReport(report) {
      const reportId = newId('rpt');
      await own((o) =>
        o.tx.insert(reports).values({
          id: reportId,
          projectId: job.projectId,
          jobId: job.jobId,
          kind: job.kind === 'advise' ? 'advisor' : 'decision',
          question: typeof report.question === 'string' ? report.question : null,
          report: { ...report, reportId },
        }),
      );
      return reportId;
    },

    async saveAdvisorMessage(value) {
      const message = advisorMessageSchema.omit({ messageId: true }).parse(value);
      const messageId = newId('msg');
      await own(async (o) => {
        const [thread] = await o.tx
          .select({ id: advisorThreads.id })
          .from(advisorThreads)
          .where(
            and(
              eq(advisorThreads.id, message.threadId),
              eq(advisorThreads.projectId, job.projectId),
            ),
          );
        if (!thread) throw new AppError('E_NOT_FOUND', 'No such advisor thread in this project.');
        await o.tx.insert(advisorMessages).values({
          id: messageId,
          threadId: message.threadId,
          versionId: message.versionId,
          role: message.role,
          content: { ...message, messageId },
          jobId: job.jobId,
        });
      });
      return messageId;
    },

    async saveFindings(computed: ComputedFinding[]) {
      if (job.kind !== 'review') {
        throw new AppError('E_INTERNAL', 'Only review jobs save reviewer findings.');
      }
      return own(async (o) => {
        let appliedVersionId: string | null = null;
        if (job.proposalId) {
          const [p] = await o.tx
            .select({ applied: proposals.appliedVersionId })
            .from(proposals)
            .where(eq(proposals.id, job.proposalId));
          appliedVersionId = p?.applied ?? null;
        }
        // A retry after a crash finds its own earlier findings: one job never lists a finding twice.
        const target: Finding['target'] = job.proposalId
          ? { kind: 'proposal', proposalId: job.proposalId, appliedVersionId }
          : { kind: 'version', versionId: job.versionId ?? '' };
        const saved = await o.tx.select().from(findings).where(eq(findings.jobId, job.jobId));
        if (saved.length > 0) {
          return saved.map((row) =>
            findingSchema.parse({
              ...computedFindingSchema.parse(row.payload),
              findingId: row.id,
              status: row.status,
              target,
            }),
          );
        }
        const kept = job.proposalId ? null : await earlierDecisions(o.tx);
        const out: Finding[] = [];
        for (const f of computed) {
          const findingId = newId('fnd');
          const status = kept?.(f) ?? 'open';
          await o.tx.insert(findings).values({
            id: findingId,
            projectId: job.projectId,
            versionId: job.proposalId ? null : job.versionId,
            proposalId: job.proposalId,
            jobId: job.jobId,
            source: f.source,
            item: f.item,
            severity: f.severity,
            nodeIds: f.nodeIds,
            payload: f,
            status,
          });
          out.push({
            ...f,
            findingId,
            status,
            target,
          });
        }
        return out;
      });
    },

    async reviewOf(versionId) {
      return read(async (tx) => {
        // A review of a proposal counts for the version it became.
        const became = tx
          .select({ id: proposals.id })
          .from(proposals)
          .where(
            and(eq(proposals.projectId, job.projectId), eq(proposals.appliedVersionId, versionId)),
          );
        const [latest] = await tx
          .select({ id: jobs.id })
          .from(jobs)
          .where(
            and(
              eq(jobs.projectId, job.projectId),
              eq(jobs.kind, 'review'),
              eq(jobs.status, 'succeeded'),
              or(eq(jobs.versionId, versionId), inArray(jobs.proposalId, became)),
            ),
          )
          .orderBy(desc(jobs.finishedAt))
          .limit(1);
        if (!latest) return null;
        const rows = await tx
          .select()
          .from(findings)
          .where(and(eq(findings.jobId, latest.id), eq(findings.status, 'open')))
          .orderBy(findings.id);
        return rows.map((row) => computedFindingSchema.parse(row.payload));
      });
    },

    async saveProposal(record) {
      const inputHash = runs.inputHash({ doc: record.proposedVersionDoc });
      const proposalId = newId('prp');
      return own(async (o) => {
        // A retry after a crash finds the proposal its first attempt saved.
        const [saved] = await o.tx
          .select({ id: proposals.id })
          .from(proposals)
          .where(and(eq(proposals.jobId, job.jobId), eq(proposals.inputHash, inputHash)));
        if (saved) return saved.id;
        const [check] = await o.tx
          .select({
            id: engineRuns.id,
            cost: sql<string | null>`${engineRuns.result} -> 'cost' ->> 'status'`,
          })
          .from(engineRuns)
          .where(
            and(
              eq(engineRuns.id, record.checkRunId),
              eq(engineRuns.projectId, job.projectId),
              eq(engineRuns.inputHash, inputHash),
            ),
          );
        if (!check) {
          throw new AppError(
            'E_INTERNAL',
            "A proposal's check run must be a stored run of this project with the proposal's input hash.",
          );
        }
        await o.tx.insert(proposals).values({
          id: proposalId,
          jobId: job.jobId,
          projectId: job.projectId,
          baseVersionId: record.baseVersionId,
          baselineRunId: record.baselineRunId,
          destinationHeadId: record.destinationHeadVersionId,
          requirementRev: job.requirementRev,
          basisId: record.basisId,
          clientRev: job.clientRev,
          doc: record.proposedVersionDoc,
          docHash: hashCanonical(record.proposedVersionDoc),
          inputHash,
          diffSummary: record.diffSummary,
          proposedRequirement: record.proposedRequirement ?? null,
          checks: record.checks,
          runId: record.checkRunId,
          policy: record.policy,
          policyDigest: storedPolicyDigest(record.policy),
          inputOrigins: record.inputOrigins,
          versionOrigin: record.versionOrigin,
          state: 'checked',
        });
        // An unpriced design has no cost to beat.
        if (job.kind === 'draft' && check.cost === 'AVAILABLE') {
          await scheduleAlternatives(o.tx, job.jobId, {
            id: proposalId,
            docHash: hashCanonical(record.proposedVersionDoc),
            inputHash,
            runId: record.checkRunId,
          });
        }
        // A job that names a proposal keeps that pin; its own one is found by its job.
        if (!job.proposalId)
          await o.tx.update(jobs).set({ proposalId }).where(eq(jobs.id, job.jobId));
        return proposalId;
      });
    },
  };

  const checkpoint = createCheckpointStore(own, job.jobId);

  return {
    llm: createJobLlm({ ...services, own, job, signal: signals.hard }),
    engine,
    optimizer: services.search.port({
      ...job,
      // Only the Architect's own report names it.
      leastBudget: job.kind === 'architect' && job.resumeOf === null,
      evaluations: () => own(({ tx }) => searchEvaluationsLeft(tx, job.jobId)),
      signal: signals.soft,
      hardSignal: signals.hard,
      deadline: job.attemptDeadline ?? null,
      own,
      loadCheckpoint: checkpoint.load,
      saveCheckpoint: (tx, stepId, data) => saveCheckpoint(tx, job.jobId, stepId, data),
      charge: (tx, count) => takeSearchEvaluations(tx, job.jobId, count),
    }),
    scenarios,
    knowledge: knowledgePort(services.knowledge, job.policy, services.bundles),
    bundles: services.bundles,
    store,
    span,
    checkpoint,
  };
}
