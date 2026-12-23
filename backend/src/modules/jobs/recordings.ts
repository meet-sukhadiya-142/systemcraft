import { type Executor, schema, type Tx } from '@systemcraft/db';
import {
  AppError,
  type ConfirmedRequirement,
  hashCanonical,
  type JobEvent,
  jobEventSchema,
  type JobInput,
  jobInputSchema,
  jobKindSchema,
  type JobResult,
  jobResultSchema,
  type RecordingSummary,
  type ReplayRecording,
} from '@systemcraft/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { requirementAt } from '#modules/editor/index.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from './core.js';
import { normaliseText } from './fixture-tags.js';
import { traceIdOf } from './tracing/span.js';

const {
  advisorMessages,
  engineRuns,
  findings,
  graphVersions,
  jobs,
  proposals,
  replayRecordings,
  reports,
} = schema;

// Module 08 JOB-07 (CONTRACTS §3.8, §5.13; GD-26, finding 26): a verified job is recorded with its validated
// events, the digest of its question and the evidence it cites, then published for judges explicitly. The
// digest holds everything that defines the question and no IDs, so a fresh sample copy can match and a
// different question cannot. Scenario options and search records join it with module 12.

export interface Release {
  imageId: string;
  bundleDigests: Record<string, string>;
  promptVersion: string;
}

export const releaseOf = (core: JobsCore): Release => ({
  imageId: core.ctx.env.build.sha,
  bundleDigests: { ...core.ctx.bundles.manifest.digests },
  promptVersion: core.ctx.bundles.manifest.prompts,
});

/** CONTRACTS §3.8 `ReplayDigestInput`, as far as the delivered modules define it. */
export function digestInputOf(
  core: JobsCore,
  input: JobInput,
  baseDocHash: string | null,
  requirement: ConfirmedRequirement | null,
) {
  const text =
    'requirement' in input
      ? input.requirement
      : 'question' in input && input.question
        ? input.question
        : null;
  return {
    kind: input.kind,
    ...('mode' in input ? { mode: input.mode } : {}),
    ...(text === null ? {} : { text: normaliseText(text) }),
    baseDocHash,
    surge: 'basis' in input && input.basis?.surge ? input.basis.surge : null,
    ...('pinnedMove' in input && input.pinnedMove ? { pinnedMove: input.pinnedMove } : {}),
    ...('space' in input && input.space
      ? {
          space: {
            request: input.space,
            spaceDigest: hashCanonical(input.space),
            locks: input.space.locks ?? null,
          },
        }
      : {}),
    ...('scenarioSetId' in input ? { scenarioSet: true } : {}),
    requirement: requirement
      ? {
          specHash: hashCanonical(requirement.spec),
          traits: [...requirement.traits].sort(),
          confirmed: requirement.confirmed,
        }
      : null,
    ...('answers' in input && input.answers ? { answers: input.answers.items } : {}),
    promptVersion: core.ctx.bundles.manifest.prompts,
    schemaVersions: { engine: core.ctx.bundles.manifest.engine },
    bundleDigests: { ...core.ctx.bundles.manifest.digests },
  };
}

export type DigestInput = ReturnType<typeof digestInputOf>;

/** The input without its replay reference: the question a replay asks. */
export function questionOf(input: JobInput): JobInput {
  if (!('replay' in input) || !input.replay) return input;
  return jobInputSchema.parse(
    Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'replay')),
  );
}

export const evidenceSchema = z.looseObject({
  runs: z.array(
    z.strictObject({ inputHash: z.string(), resultHash: z.string(), input: z.unknown() }),
  ),
  scenarioSets: z.array(z.unknown()),
  proposal: z
    .looseObject({
      proposedVersionDoc: z.unknown(),
      diffSummary: z.string(),
      versionOrigin: z.string(),
      inputOrigins: z.unknown(),
      proposedRequirement: z.unknown().optional(),
      checks: z.unknown(),
      checkRunInputHash: z.string(),
      policy: z.record(z.string(), z.unknown()),
    })
    .optional(),
  report: z.record(z.string(), z.unknown()).optional(),
  message: z.record(z.string(), z.unknown()).optional(),
  findings: z.array(z.record(z.string(), z.unknown())).optional(),
  /** The recorded question, so a mismatch can name each differing field. */
  question: z.record(z.string(), z.unknown()),
});
export type Evidence = z.infer<typeof evidenceSchema>;

const resultRefSchema = z.looseObject({ result: jobResultSchema.nullable().optional() });

const eventsOf = (db: Executor, core: JobsCore, jobId: string): Promise<JobEvent[]> =>
  core.events.since(db, jobId, 0, 10_000);

/** The deep walk of module 08 JOB-07: every run, proposal, report, message and finding the job cites. */
async function evidenceOf(
  tx: Tx,
  core: JobsCore,
  job: typeof jobs.$inferSelect,
  events: JobEvent[],
  question: DigestInput,
): Promise<Evidence> {
  const runIds = new Set<string>();
  for (const event of events) if (event.type === 'engine_run') runIds.add(event.data.runId);
  if (job.baselineRunId) runIds.add(job.baselineRunId);

  const evidence: Evidence = { runs: [], scenarioSets: [], question };
  if (job.proposalId) {
    const [p] = await tx.select().from(proposals).where(eq(proposals.id, job.proposalId));
    if (p) {
      runIds.add(p.runId);
      evidence.proposal = {
        proposedVersionDoc: p.doc,
        diffSummary: p.diffSummary,
        versionOrigin: p.versionOrigin,
        inputOrigins: p.inputOrigins,
        ...(p.proposedRequirement ? { proposedRequirement: p.proposedRequirement } : {}),
        checks: p.checks,
        checkRunInputHash: p.inputHash,
        policy: z.record(z.string(), z.unknown()).parse(p.policy),
      };
    }
  }
  if (runIds.size > 0) {
    const rows = await tx
      .select({
        inputHash: engineRuns.inputHash,
        resultHash: engineRuns.resultHash,
        input: engineRuns.input,
      })
      .from(engineRuns)
      .where(and(eq(engineRuns.projectId, job.projectId), inArray(engineRuns.id, [...runIds])));
    evidence.runs = rows.map((r) => ({
      inputHash: r.inputHash,
      resultHash: r.resultHash,
      input: r.input,
    }));
  }
  const ref = resultRefSchema.safeParse(job.resultRef);
  const result = ref.success ? (ref.data.result ?? null) : null;
  if (result?.type === 'report') {
    const [r] = await tx
      .select({ report: reports.report })
      .from(reports)
      .where(eq(reports.id, result.id));
    if (r) evidence.report = z.record(z.string(), z.unknown()).parse(r.report);
  }
  if (result?.type === 'advisor_message') {
    const [m] = await tx
      .select({ content: advisorMessages.content })
      .from(advisorMessages)
      .where(eq(advisorMessages.id, result.id));
    if (m) evidence.message = z.record(z.string(), z.unknown()).parse(m.content);
  }
  const found = await tx
    .select({ payload: findings.payload })
    .from(findings)
    .where(eq(findings.jobId, job.id));
  if (found.length > 0) {
    evidence.findings = found.map((f) => z.record(z.string(), z.unknown()).parse(f.payload));
  }
  return evidence;
}

const summaryOf = (row: typeof replayRecordings.$inferSelect): RecordingSummary => ({
  recordingId: row.id,
  kind: jobKindSchema.parse(row.kind),
  label: row.label,
  release: releaseSchema.parse(row.release),
  visibility: row.visibility === 'judge' ? 'judge' : 'team',
  publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

const releaseSchema = z.strictObject({
  imageId: z.string(),
  bundleDigests: z.record(z.string(), z.string()),
  promptVersion: z.string(),
});

/** At most this many recorded events are returned inline ("events abridged", CONTRACTS §5.13). */
const ABRIDGED = 50;

function recordingOf(
  row: typeof replayRecordings.$inferSelect,
  events: JobEvent[],
): ReplayRecording {
  const ref = resultRefSchema.safeParse({ result: row.result });
  return {
    ...summaryOf(row),
    projectId: row.projectId,
    sourceJobId: row.sourceJobId,
    inputDigest: row.inputDigest,
    events: events.slice(0, ABRIDGED),
    result: ref.success ? (ref.data.result ?? null) : null,
    traceId: row.traceId,
  };
}

const isJudge = (c: RequestContext) => c.actor.kind === 'guest' || c.workspace.kind === 'demo';

/** Stored events, validated again on the way out (they were validated when recorded). */
export const validEvents = (value: unknown): JobEvent[] =>
  z
    .array(z.unknown())
    .parse(value)
    .flatMap((item) => {
      const parsed = jobEventSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });

export function createRecordings(core: JobsCore) {
  return {
    async create(
      c: RequestContext,
      body: { jobId: string; label: string },
    ): Promise<ReplayRecording> {
      if (isJudge(c)) throw new AppError('E_FORBIDDEN_ROLE', 'Judge access cannot record runs.');
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const [job] = await tx.select().from(jobs).where(eq(jobs.id, body.jobId));
        if (!job)
          throw new AppError('E_NOT_FOUND', 'No such job.', { details: [{ field: '/jobId' }] });
        await requireProject(tx, c, job.projectId, 'write');
        if (job.status !== 'succeeded') {
          throw new AppError('E_JOB_STATE', 'Only a succeeded job can be recorded.');
        }
        const events = await eventsOf(tx, core, job.id);
        const origins = new Set(
          events.flatMap((e) => (e.type === 'llm_call' ? [e.data.origin] : [])),
        );
        const testing = core.ctx.env.appEnv === 'local' || core.ctx.env.appEnv === 'preview';
        if (origins.has('replay') || (origins.has('fixture') && !testing)) {
          throw new AppError('E_JOB_STATE', 'Only a live job can be recorded here.');
        }
        if (events.some((e) => e.type === 'gate' && e.data.status === 'fail')) {
          throw new AppError('E_JOB_STATE', 'A job with a failed check cannot be recorded.');
        }
        const input = jobInputSchema.parse(job.input);
        const [version] = job.versionId
          ? await tx
              .select({ docHash: graphVersions.docHash })
              .from(graphVersions)
              .where(eq(graphVersions.id, job.versionId))
          : [];
        const requirement = await requirementAt(tx, job.projectId, job.requirementRev);
        const question = digestInputOf(
          core,
          questionOf(input),
          version?.docHash ?? null,
          requirement,
        );
        const evidence = await evidenceOf(tx, core, job, events, question);
        const ref = resultRefSchema.safeParse(job.resultRef);
        const result: JobResult | null = ref.success ? (ref.data.result ?? null) : null;
        const id = newId('rec');
        const [row] = await tx
          .insert(replayRecordings)
          .values({
            id,
            projectId: job.projectId,
            kind: job.kind,
            label: body.label,
            sourceJobId: job.id,
            inputDigest: hashCanonical(question),
            release: releaseOf(core),
            visibility: 'team',
            events,
            result,
            evidence,
            traceId: traceIdOf(job.id),
          })
          .returning();
        if (!row) throw new AppError('E_INTERNAL', 'The recording could not be stored.');
        return recordingOf(row, events);
      });
    },

    async publish(c: RequestContext, recordingId: string): Promise<ReplayRecording> {
      if (isJudge(c)) throw new AppError('E_FORBIDDEN_ROLE', 'Judge access cannot publish runs.');
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        const [row] = await tx
          .select()
          .from(replayRecordings)
          .where(eq(replayRecordings.id, recordingId));
        if (!row) throw new AppError('E_NOT_FOUND', 'No such recording.');
        await requireProject(tx, c, row.projectId, 'write');
        const release = releaseSchema.parse(row.release);
        if (hashCanonical(release) !== hashCanonical(releaseOf(core))) {
          throw new AppError(
            'E_REPLAY_MISMATCH',
            'Only a recording of the running release can be published.',
            {
              details: [
                { field: '/release', recorded: release.imageId, running: core.ctx.env.build.sha },
              ],
            },
          );
        }
        const [updated] = await tx
          .update(replayRecordings)
          .set({ visibility: 'judge', publishedAt: row.publishedAt ?? new Date() })
          .where(eq(replayRecordings.id, recordingId))
          .returning();
        if (!updated) throw new AppError('E_INTERNAL', 'The recording could not be published.');
        return recordingOf(updated, validEvents(updated.events));
      });
    },

    async list(c: RequestContext): Promise<RecordingSummary[]> {
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        // Row-level security admits this workspace's recordings and, for the Judges workspace, published ones.
        const rows = await tx
          .select()
          .from(replayRecordings)
          .where(isJudge(c) ? eq(replayRecordings.visibility, 'judge') : undefined)
          .orderBy(asc(replayRecordings.createdAt));
        return rows.map(summaryOf);
      });
    },
  };
}

export type Recordings = ReturnType<typeof createRecordings>;
