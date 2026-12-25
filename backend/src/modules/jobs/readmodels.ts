import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  aiEffortSchema,
  type AdvisorThreadResponse,
  advisorMessageSchema,
  architectureDocSchema,
  basisRequestSchema,
  type DecisionReport,
  decisionReportSchema,
  inputOriginsSchema,
  type Job,
  type JobOrigin,
  jobInputSchema,
  jobKindSchema,
  jobResultSchema,
  jobStatusSchema,
  type Proposal,
  proposalCheckSchema,
  type ProjectTraceRun,
  readyToApplySchema,
  requirementSpecSchema,
  searchResultSchema,
  spanKindSchema,
  traitIdSchema,
  type TraceResponse,
  type TraceSpan,
} from '@systemcraft/domain';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '#core/http/context.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from './core.js';
import { KINDS } from './kinds.js';
import { traceIdOf } from './tracing/span.js';

const { advisorMessages, advisorThreads, jobEvents, jobs, proposals, reports, traceSpans } = schema;

// Module 08 JOB-05 (CONTRACTS §5.8, §5.9, §5.10): the job, trace, report and advisor-thread read models. Each
// resolves its project through requireProject in the caller's workspace (404 elsewhere), and the LLM cost
// always comes from the ledger, never from spans.

const resultRefSchema = z.looseObject({
  result: jobResultSchema.nullable().optional(),
  search: searchResultSchema.optional(),
});
const errorSchema = z.strictObject({ code: z.string(), message: z.string() }).nullable();

function originOf(origins: ReadonlySet<string>): JobOrigin {
  if (origins.size === 0) return 'none';
  if (origins.size > 1) return 'mixed';
  const [only] = [...origins];
  return only === 'fixture' || only === 'live' || only === 'replay' ? only : 'mixed';
}

/** LLM-call counts, tokens, engine runs and origins per job, from the durable events. */
async function eventFacts(db: Executor, jobIds: string[]) {
  const out = new Map<
    string,
    {
      llmCalls: number;
      tokensIn: number;
      tokensOut: number;
      engineRuns: number;
      origins: Set<string>;
    }
  >();
  if (jobIds.length === 0) return out;
  const rows = await db
    .select({
      jobId: jobEvents.jobId,
      llmCalls: sql<number>`COUNT(*) FILTER (WHERE ${jobEvents.type} = 'llm_call')::int`,
      tokensIn: sql<number>`COALESCE(SUM((${jobEvents.payload} ->> 'tokensIn')::int) FILTER (WHERE ${jobEvents.type} = 'llm_call'), 0)::int`,
      tokensOut: sql<number>`COALESCE(SUM((${jobEvents.payload} ->> 'tokensOut')::int) FILTER (WHERE ${jobEvents.type} = 'llm_call'), 0)::int`,
      // A search stores the run of each design it evaluates and announces it in the candidate's own event.
      engineRuns: sql<number>`COUNT(*) FILTER (WHERE ${jobEvents.type} = 'engine_run' OR (${jobEvents.type} = 'candidate' AND ${jobEvents.payload} ->> 'source' = 'enumerator' AND ${jobEvents.payload} ->> 'resultHash' IS NOT NULL))::int`,
      origins: sql<
        string[]
      >`COALESCE(array_agg(DISTINCT ${jobEvents.payload} ->> 'origin') FILTER (WHERE ${jobEvents.type} = 'llm_call'), '{}')`,
    })
    .from(jobEvents)
    .where(inArray(jobEvents.jobId, jobIds))
    .groupBy(jobEvents.jobId);
  for (const row of rows) {
    out.set(row.jobId, {
      llmCalls: row.llmCalls,
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      engineRuns: row.engineRuns,
      origins: new Set(row.origins),
    });
  }
  return out;
}

export function proposalOf(row: typeof proposals.$inferSelect): Proposal {
  const proposedRequirement = z
    .strictObject({ spec: requirementSpecSchema, traits: z.array(traitIdSchema) })
    .nullable()
    .parse(row.proposedRequirement ?? null);
  return {
    proposalId: row.id,
    jobId: row.jobId,
    state: z.enum(['checked', 'applied', 'superseded']).parse(row.state),
    readyToApply: readyToApplySchema.parse({
      proposalId: row.id,
      proposedVersionDoc: architectureDocSchema.parse(row.doc),
      diffSummary: row.diffSummary,
      versionOrigin: row.versionOrigin,
      inputOrigins: inputOriginsSchema.parse(row.inputOrigins),
      baseVersionId: row.baseVersionId,
      baselineRunId: row.baselineRunId,
      destinationHeadVersionId: row.destinationHeadId,
      basisId: row.basisId,
      ...(proposedRequirement ? { proposedRequirement } : {}),
    }),
    checks: z.array(proposalCheckSchema).parse(row.checks),
    appliedVersionId: row.appliedVersionId,
  };
}

export function createReadModels(core: JobsCore) {
  /** A job of a project in the caller's workspace; 404 for anything else. */
  async function readableJob(tx: Executor, c: RequestContext, jobId: string) {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    if (!job) throw new AppError('E_NOT_FOUND', 'No such job.');
    await requireProject(tx, c, job.projectId, 'read').catch((error: unknown) => {
      throw error instanceof AppError && error.code === 'E_NOT_FOUND'
        ? new AppError('E_NOT_FOUND', 'No such job.')
        : error;
    });
    return job;
  }

  async function jobView(tx: Executor, row: typeof jobs.$inferSelect): Promise<Job> {
    const [latest, facts, costs, proposal] = await Promise.all([
      core.events.latest(tx, [row.id]),
      eventFacts(tx, [row.id]),
      core.ledger.costOfJobs(tx, [row.id]),
      tx.select().from(proposals).where(eq(proposals.jobId, row.id)),
    ]);
    // A continued search shows the basis of the request that began it.
    const input =
      (await core.search.lineage(tx, row.id)).at(-1)?.input ?? jobInputSchema.parse(row.input);
    const ref = resultRefSchema.safeParse(row.resultRef);
    const search = ref.success ? ref.data.search : undefined;
    const now = latest.get(row.id);
    const kind = jobKindSchema.parse(row.kind);
    // The effort the job was admitted with, pinned in its settings snapshot; null for non-LLM kinds.
    const effort = KINDS[kind].usesLlm
      ? (aiEffortSchema.safeParse(z.record(z.string(), z.unknown()).parse(row.config)['ai.effort'])
          .data ?? 'medium')
      : null;
    return {
      jobId: row.id,
      projectId: row.projectId,
      versionId: row.versionId,
      kind,
      effort,
      status: jobStatusSchema.parse(row.status),
      stage: now?.stage ?? null,
      progress: now?.progress ?? null,
      origin: originOf(facts.get(row.id)?.origins ?? new Set()),
      llmCostMicroUsd: costs.get(row.id) ?? 0,
      proposal: proposal[0] ? proposalOf(proposal[0]) : null,
      result: ref.success ? (ref.data.result ?? null) : null,
      basisId: row.basisId,
      requirementRev: row.requirementRev,
      basis: 'basis' in input && input.basis ? basisRequestSchema.parse(input.basis) : null,
      baselineRunId: row.baselineRunId,
      destinationHeadVersionId: row.destinationHeadId,
      ...('threadId' in input && input.threadId ? { threadId: input.threadId } : {}),
      attempt: row.attempt,
      cancelRequested: row.cancelRequestedAt !== null,
      tags: row.tags,
      ...(search ? { search } : {}),
      error: errorSchema.parse(row.error ?? null),
      createdAt: row.createdAt.toISOString(),
      startedAt: row.startedAt ? row.startedAt.toISOString() : null,
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    };
  }

  const spanOf = (
    row: typeof traceSpans.$inferSelect,
    current: { attempt: number; finished: boolean } | null,
  ): TraceSpan => {
    // An open span whose attempt is no longer current, or whose job has finished, was abandoned.
    const abandoned =
      row.status === 'open' &&
      current !== null &&
      (current.finished || (row.attempt !== null && row.attempt !== current.attempt));
    const status = abandoned
      ? 'abandoned'
      : z.enum(['open', 'ok', 'error', 'abandoned']).parse(row.status);
    const attrs = z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
      .catch({})
      .parse(row.attrs);
    const llmAttempt = typeof attrs.llmAttempt === 'number' ? attrs.llmAttempt : 1;
    return {
      spanId: row.id,
      traceId: row.traceId,
      parentId: row.parentId,
      jobId: row.jobId,
      attempt: row.attempt,
      kind: spanKindSchema.parse(row.kind),
      name: row.name,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt ? row.endedAt.toISOString() : null,
      status,
      attrs,
      ...(row.kind === 'llm'
        ? {
            llm: {
              origin: z.enum(['fixture', 'live', 'replay']).catch('live').parse(row.origin),
              model: row.model ?? 'unknown',
              promptVersion: row.promptVersion ?? 'unknown',
              promptHash: row.promptHash ?? '',
              promptRef: row.promptRef,
              ledgerId: row.ledgerId,
              tokensIn: row.tokensIn,
              tokensOut: row.tokensOut,
              costMicroUsd: row.costMicroUsd === null ? null : Number(row.costMicroUsd),
              cacheHit: row.cacheHit ?? false,
              attempt: llmAttempt,
              servedModel: row.servedModel,
              servedDeploymentId: null,
              attemptedRetries: null,
              attemptedFallbacks: null,
              costSource:
                row.costSource === 'proxy' || row.costSource === 'usage_rates'
                  ? row.costSource
                  : null,
            },
          }
        : {}),
    };
  };

  return {
    readableJob,

    async job(c: RequestContext, jobId: string): Promise<Job> {
      return tenantDb(core.ctx, c)(async (tx) => jobView(tx, await readableJob(tx, c, jobId)));
    },

    async trace(c: RequestContext, traceId: string): Promise<TraceResponse> {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const rows = await tx
          .select()
          .from(traceSpans)
          .where(eq(traceSpans.traceId, traceId))
          .orderBy(asc(traceSpans.startedAt));
        const projectId = rows[0]?.projectId;
        if (!projectId) throw new AppError('E_NOT_FOUND', 'No such trace.');
        await requireProject(tx, c, projectId, 'read').catch(() => {
          throw new AppError('E_NOT_FOUND', 'No such trace.');
        });
        const jobId = rows.find((r) => r.jobId)?.jobId ?? null;
        const [job] = jobId
          ? await tx
              .select({ attempt: jobs.attempt, finishedAt: jobs.finishedAt })
              .from(jobs)
              .where(eq(jobs.id, jobId))
          : [];
        const current = job ? { attempt: job.attempt, finished: job.finishedAt !== null } : null;
        return {
          traceId,
          jobId,
          spans: rows.map((row) => spanOf(row, current)),
          gaps: [],
        };
      });
    },

    async prompt(c: RequestContext, traceId: string, spanId: string) {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const [span] = await tx
          .select({ projectId: traceSpans.projectId })
          .from(traceSpans)
          .where(and(eq(traceSpans.id, spanId), eq(traceSpans.traceId, traceId)));
        const record = span ? await core.prompts.get(tx, spanId) : null;
        if (!span?.projectId || !record || record.projectId !== span.projectId) {
          throw new AppError('E_NOT_FOUND', 'No such prompt record.');
        }
        // Members of that project only (A§12.4).
        await requireProject(tx, c, span.projectId, 'read').catch(() => {
          throw new AppError('E_NOT_FOUND', 'No such prompt record.');
        });
        return {
          promptVersion: record.promptVersion,
          promptHash: record.promptHash,
          redactedMessages: record.redactedMessages,
          retrievalManifest: record.retrievalManifest,
          expiresAt: record.expiresAt,
        };
      });
    },

    async projectTraces(
      c: RequestContext,
      projectId: string,
      limit: number,
    ): Promise<ProjectTraceRun[]> {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        await requireProject(tx, c, projectId, 'read');
        const rows = await tx
          .select()
          .from(jobs)
          .where(eq(jobs.projectId, projectId))
          .orderBy(desc(jobs.createdAt))
          .limit(limit);
        const ids = rows.map((r) => r.id);
        const [facts, costs] = await Promise.all([
          eventFacts(tx, ids),
          core.ledger.costOfJobs(tx, ids),
        ]);
        return rows.map((row) => {
          const f = facts.get(row.id);
          const kind = jobKindSchema.parse(row.kind);
          const effort = KINDS[kind].usesLlm
            ? (aiEffortSchema.safeParse(
                z.record(z.string(), z.unknown()).parse(row.config)['ai.effort'],
              ).data ?? 'medium')
            : null;
          return {
            traceId: traceIdOf(row.id),
            jobId: row.id,
            kind,
            effort,
            status: jobStatusSchema.parse(row.status),
            startedAt: row.startedAt ? row.startedAt.toISOString() : null,
            durationMs:
              row.startedAt && row.finishedAt
                ? row.finishedAt.getTime() - row.startedAt.getTime()
                : null,
            llmCalls: f?.llmCalls ?? 0,
            tokensIn: f?.tokensIn ?? 0,
            tokensOut: f?.tokensOut ?? 0,
            llmCostMicroUsd: costs.get(row.id) ?? 0,
            engineRuns: f?.engineRuns ?? 0,
            origin: originOf(f?.origins ?? new Set()),
          };
        });
      });
    },

    async report(c: RequestContext, reportId: string): Promise<DecisionReport> {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const [row] = await tx.select().from(reports).where(eq(reports.id, reportId));
        if (!row) throw new AppError('E_NOT_FOUND', 'No such report.');
        await requireProject(tx, c, row.projectId, 'read').catch(() => {
          throw new AppError('E_NOT_FOUND', 'No such report.');
        });
        const report = decisionReportSchema.parse(row.report);
        return row.jobId === null ? report : { ...report, jobId: row.jobId };
      });
    },

    async thread(c: RequestContext, threadId: string): Promise<AdvisorThreadResponse> {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const [thread] = await tx
          .select()
          .from(advisorThreads)
          .where(eq(advisorThreads.id, threadId));
        if (!thread) throw new AppError('E_NOT_FOUND', 'No such thread.');
        await requireProject(tx, c, thread.projectId, 'read').catch(() => {
          throw new AppError('E_NOT_FOUND', 'No such thread.');
        });
        const rows = await tx
          .select({ content: advisorMessages.content })
          .from(advisorMessages)
          .where(eq(advisorMessages.threadId, threadId))
          .orderBy(desc(advisorMessages.createdAt))
          .limit(50);
        return {
          threadId,
          projectId: thread.projectId,
          messages: rows.reverse().flatMap((row) => {
            const parsed = advisorMessageSchema.safeParse(row.content);
            return parsed.success ? [parsed.data] : [];
          }),
        };
      });
    },
  };
}

export type ReadModels = ReturnType<typeof createReadModels>;
