import { schema, type Tx, withSystem, withTenant } from '@systemcraft/db';
import {
  type AdvisorMessage,
  advisorMessageSchema,
  AppError,
  architectureDocSchema,
  type EngineInput,
  engineInputSchema,
  type InputOrigins,
  inputOriginsSchema,
  type JobContext,
  jobInputSchema,
  jobKindSchema,
  type JobOutcome,
  type PolicyContext,
  policyContextSchema,
} from '@systemcraft/domain';
import { policyDigest, policyFor } from '@systemcraft/knowledge';
import { and, desc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { genericDesign, requirementAt } from '#modules/editor/index.js';
import { allowanceSchema, checkpointSchema } from './checkpoint.js';
import type { JobsCore } from './core.js';
import { buildDeps } from './deps.js';
import { scheduleReview } from './follow-ups.js';
import { isReplay, KINDS, pipelineOf, resumeOf } from './kinds.js';
import type { Claimed, Own } from './types.js';
import { proposedRequirementSchema } from './proposals.js';
import {
  type AttemptRef,
  type Final,
  finaliseLocked,
  StaleAttempt,
  withOwnership,
} from './ownership.js';
import { runReplay } from './replay.js';
import { traceIdOf } from './tracing/span.js';

const { advisorMessages, engineRuns, graphVersions, jobs, projects, proposals } = schema;

// Module 08 §2.3 "Claim", "Lease", "Deadlines in the pipeline", "Cancel" and "Outcome": one attempt of one
// job on this process. The claim is an idempotent UPDATE; every later write is fenced by withOwnership.

const interval = (seconds: number) => sql`make_interval(secs => ${seconds})`;

export type { Claimed };

const configDurationSchema = z.number().int().min(1);

/** The pinned attempt deadline of a job, from its settings snapshot (module 07 `jobs.<kind>.maxDurationSec`). */
function durationOf(kindValue: string, config: unknown): number {
  const kind = jobKindSchema.parse(kindValue);
  const key = KINDS[kind].durationKey;
  const pinned = z.record(z.string(), z.unknown()).safeParse(config);
  const value = pinned.success && Object.hasOwn(pinned.data, key) ? pinned.data[key] : undefined;
  const parsed = configDurationSchema.safeParse(value);
  return parsed.success ? parsed.data : kind === 'alternatives' ? 10 : 60;
}

/** Starts an attempt, or returns null (already running, finished, cancelled or out of attempts). */
export async function claim(core: JobsCore, jobId: string): Promise<Claimed | null> {
  return withSystem(core.db, async (tx) => {
    const [job] = await tx
      .select({ kind: jobs.kind, config: jobs.config })
      .from(jobs)
      .where(eq(jobs.id, jobId));
    if (!job) return null;
    const kindSec = durationOf(job.kind, job.config);
    const leaseSec = core.timings.leaseSec;
    const infinity = sql`'infinity'::timestamptz`;
    const [row] = await tx
      .update(jobs)
      .set({
        status: 'running',
        attempt: sql`${jobs.attempt} + 1`,
        leaseOwner: core.owner,
        leaseExpiresAt: sql`least(now() + ${interval(leaseSec)}, now() + ${interval(kindSec)}, coalesce(${jobs.jobDeadline}, ${infinity}))`,
        attemptDeadline: sql`least(now() + ${interval(kindSec)}, coalesce(${jobs.jobDeadline}, ${infinity}))`,
        jobDeadline: sql`coalesce(${jobs.jobDeadline}, now() + ${interval(2 * kindSec + leaseSec)})`,
        startedAt: sql`coalesce(${jobs.startedAt}, now())`,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'queued'), lt(jobs.attempt, 2)))
      .returning();
    if (!row) return null;
    const [project] = await tx
      .select({ workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.id, row.projectId));
    if (!project?.workspaceId) return null;
    return { ...row, workspaceId: project.workspaceId, input: jobInputSchema.parse(row.input) };
  });
}

/** Stops the attempt: `stale` and `deadline` are hard stops; `cancelled` lets an in-flight call finish. */
type StopReason = 'stale' | 'deadline' | 'cancelled';

export interface RunningAttempt {
  ref: AttemptRef;
  attemptDeadline: Date;
  stop(reason: StopReason): void;
}

/**
 * Evaluates the basis a search starts from and pins its run, once: submission resolved the basis, and evaluating it
 * there would hold up the request.
 */
async function pinBaseline(core: JobsCore, job: Claimed, own: Own): Promise<void> {
  const generic = genericOf(core, job);
  if (generic && !job.baselineRunId) {
    await pinRun(core, job, own, { doc: generic.doc });
    return;
  }
  if (!job.basisId || job.baselineRunId || !job.versionId) return;
  const { input, versionId, requirementRev } = job;
  const request = 'basis' in input && input.basis ? input.basis : { versionId };
  const basis = await own(({ tx }) =>
    core.search.basisOf(tx, job.projectId, request, requirementRev, '/input/basis/versionId'),
  );
  if (basis.basisId !== job.basisId)
    throw new AppError(
      'E_PROOF_STALE',
      'The design to improve changed since the job was submitted.',
    );
  await pinRun(core, job, own, basis.input);
}

/** An Architect job "from numbers" has no design of its own: it starts from the generic one, never from a version. */
const genericOf = (core: JobsCore, { input }: Claimed) =>
  input.kind === 'architect' && input.mode === 'from_numbers'
    ? genericDesign(
        input.workload,
        input.constraints,
        core.ctx.bundles.catalog.bundles.pricing.snapshotId,
      )
    : null;

async function pinRun(core: JobsCore, job: Claimed, own: Own, input: EngineInput): Promise<void> {
  const outcome = await core.runs.run((fn) => own(({ tx }) => fn(tx)), job.projectId, input);
  if (outcome.kind === 'invalid')
    throw new AppError(
      'E_GRAPH_INVALID',
      'The design has validation errors, so it has no baseline.',
    );
  const { runId } = outcome.run;
  await own(({ tx }) => tx.update(jobs).set({ baselineRunId: runId }).where(eq(jobs.id, job.id)));
  job.baselineRunId = runId;
}

/** Where the inputs of the baseline came from: the proposal it is, or the version it was read from. */
async function originsOf(tx: Tx, job: Claimed): Promise<InputOrigins> {
  const [row] = job.proposalId
    ? await tx
        .select({ origins: proposals.inputOrigins })
        .from(proposals)
        .where(eq(proposals.id, job.proposalId))
    : job.versionId
      ? await tx
          .select({ origins: graphVersions.inputOrigins })
          .from(graphVersions)
          .where(eq(graphVersions.id, job.versionId))
      : [];
  return inputOriginsSchema.parse(row?.origins ?? {});
}

/** The thread's last messages, without the ones this job wrote in an earlier attempt. */
async function historyOf(tx: Tx, threadId: string, jobId: string): Promise<AdvisorMessage[]> {
  const rows = await tx
    .select({ content: advisorMessages.content })
    .from(advisorMessages)
    .where(
      and(
        eq(advisorMessages.threadId, threadId),
        or(isNull(advisorMessages.jobId), ne(advisorMessages.jobId, jobId)),
      ),
    )
    .orderBy(desc(advisorMessages.createdAt))
    .limit(HISTORY_LIMIT);
  return rows.reverse().flatMap((row) => {
    const parsed = advisorMessageSchema.safeParse(row.content);
    return parsed.success ? [parsed.data] : [];
  });
}
const HISTORY_LIMIT = 6;

async function contextOf(core: JobsCore, job: Claimed, signal: AbortSignal): Promise<JobContext> {
  return withTenant(core.db, job.workspaceId, async (tx: Tx) => {
    const requirement = await requirementAt(tx, job.projectId, job.requirementRev);
    let proposal: JobContext['proposal'] = null;
    // Built per job from the pinned requirement revision, never once at startup (module 10 §2.6).
    let policy: PolicyContext = policyFor(requirement, [], core.checks.subset);
    if (job.proposalId) {
      const [p] = await tx.select().from(proposals).where(eq(proposals.id, job.proposalId));
      if (!p) throw new AppError('E_NOT_FOUND', 'The pinned proposal no longer exists.');
      const stored = policyContextSchema.safeParse(p.policy);
      // A job naming a proposal runs under its stored policy, never a rebuilt one (errata 2026-12-19).
      if (!stored.success || policyDigest(stored.data) !== p.policyDigest) {
        throw new AppError('E_PROOF_STALE', "The proposal's policy no longer matches its digest.");
      }
      policy = stored.data;
      proposal = {
        proposalId: p.id,
        doc: architectureDocSchema.parse(p.doc),
        inputHash: p.inputHash,
        runId: p.runId,
        policyDigest: p.policyDigest,
        ...(p.proposedRequirement
          ? { proposedRequirement: proposedRequirementSchema.parse(p.proposedRequirement) }
          : {}),
      };
    }
    const resumed = resumeOf(job.input);
    if (resumed) {
      // "Continue search" runs under the policy stored with its scope, never one rebuilt from the project.
      ({ policy } = (await core.search.resumable(tx, job.projectId, resumed)).scope);
    }
    let baseline: JobContext['baseline'] = null;
    if (job.baselineRunId) {
      const [run] = await tx
        .select({ input: engineRuns.input, inputHash: engineRuns.inputHash })
        .from(engineRuns)
        .where(eq(engineRuns.id, job.baselineRunId));
      if (run) {
        const input: EngineInput = engineInputSchema.parse(run.input);
        baseline = {
          input,
          inputHash: run.inputHash,
          runId: job.baselineRunId,
          inputOrigins: genericOf(core, job)?.inputOrigins ?? (await originsOf(tx, job)),
          source: job.proposalId ? 'proposal' : genericOf(core, job) ? 'generic_b1' : 'basis',
        };
      }
    }
    const input = job.input;
    return {
      jobId: job.id,
      projectId: job.projectId,
      workspaceId: job.workspaceId,
      kind: input.kind,
      input,
      tags: job.tags,
      baseVersionId: job.versionId,
      basis: 'basis' in input && input.basis ? input.basis : null,
      requirementRev: job.requirementRev,
      requirement,
      policy,
      proposal,
      baseline,
      destinationHeadVersionId: job.destinationHeadId,
      attempt: job.attempt,
      attemptDeadline: (job.attemptDeadline ?? new Date()).toISOString(),
      jobDeadline: (job.jobDeadline ?? new Date()).toISOString(),
      remaining: allowanceSchema.parse(job.remaining),
      checkpoint: checkpointSchema.parse(job.checkpoint),
      config: z.record(z.string(), z.unknown()).parse(job.config),
      signal,
      ...(input.kind === 'advise' && input.threadId
        ? { history: await historyOf(tx, input.threadId, job.id) }
        : {}),
    };
  });
}

const outcomeToFinal = (outcome: JobOutcome): Final => ({
  status: outcome.status,
  result: outcome.result,
  ...(outcome.search ? { search: outcome.search } : {}),
  error: outcome.error ?? null,
});

/** Runs one claimed attempt to its end; registers it in `active` while it runs. */
export async function runAttempt(
  core: JobsCore,
  job: Claimed,
  active: Map<string, RunningAttempt>,
): Promise<void> {
  const ref: AttemptRef = {
    jobId: job.id,
    projectId: job.projectId,
    workspaceId: job.workspaceId,
    attempt: job.attempt,
    owner: core.owner,
  };
  const hard = new AbortController();
  const soft = new AbortController();
  let reason: StopReason | null = null;
  const stop = (why: StopReason) => {
    reason ??= why;
    soft.abort(why);
    if (why !== 'cancelled') hard.abort(why);
  };
  const own: Own = async (fn) => {
    try {
      return await withOwnership(core, ref, async (owned) => {
        if (owned.cancelRequested) stop('cancelled');
        return fn(owned);
      });
    } catch (error) {
      if (error instanceof StaleAttempt) stop('stale');
      throw error;
    }
  };
  const attemptDeadline = job.attemptDeadline ?? new Date();
  active.set(job.id, { ref, attemptDeadline, stop });

  const renew = setInterval(() => {
    void own(({ tx }) =>
      tx
        .update(jobs)
        .set({
          leaseExpiresAt: sql`least(now() + ${interval(core.timings.leaseSec)}, ${jobs.attemptDeadline})`,
        })
        .where(eq(jobs.id, job.id)),
    ).catch(() => undefined);
  }, core.timings.leaseRenewSec * 1000);
  renew.unref();
  // JOBS_DEADLINE_MARGIN_SEC before the deadline the pipeline's signal asks it to wrap up (an Architect search
  // persists its frontier and returns INCOMPLETE); its writes stay open until the deadline itself.
  const wrapUp = setTimeout(
    () => soft.abort('deadline'),
    Math.max(0, attemptDeadline.getTime() - core.timings.deadlineMarginSec * 1000 - Date.now()),
  );
  wrapUp.unref();
  const deadline = setTimeout(
    () => stop('deadline'),
    Math.max(0, attemptDeadline.getTime() - Date.now()),
  );
  deadline.unref();

  const finalise = (final: Final) =>
    own(async (owned) => {
      await finaliseLocked(owned.tx, owned.append, job.id, final);
      await scheduleReview(core, owned.tx, job, final);
    });

  let stageSpan: { end(status: 'ok' | 'error'): Promise<void> } | null = null;
  try {
    if (isReplay(job.input)) {
      await runReplay(core, job, own);
      return;
    }
    const pipeline = pipelineOf(core.pipelines, job.input);
    if (!pipeline) {
      await finalise({
        status: 'failed',
        result: null,
        error: { code: 'E_UNAVAILABLE', message: `No ${job.input.kind} pipeline is registered.` },
      });
      return;
    }
    // KEY-03 `openCredential`: a job pinned to its workspace's key runs only on that key, opened now.
    let transport = core.transport;
    if (job.keySource === 'workspace') {
      const opened = await core.keys.transportFor(job);
      if (!opened.ok) {
        await finalise({
          status: 'failed',
          result: null,
          error: { code: opened.code, message: opened.message },
        });
        return;
      }
      transport = opened.transport;
    }
    await pinBaseline(core, job, own);
    const context = await contextOf(core, job, soft.signal);
    const deps = buildDeps(
      {
        ...core,
        transport,
        bundles: core.ctx.bundles.catalog.bundles,
        knowledge: core.ctx.bundles.knowledge.knowledge,
      },
      {
        jobId: job.id,
        projectId: job.projectId,
        workspaceId: job.workspaceId,
        kind: job.kind,
        attempt: job.attempt,
        traceId: traceIdOf(job.id),
        tags: job.tags,
        config: z.record(z.string(), z.unknown()).parse(job.config),
        keySource: job.keySource === 'workspace' ? 'workspace' : 'platform',
        credentialId: job.credentialId,
        versionId: job.versionId,
        requirementRev: job.requirementRev,
        basisId: job.basisId,
        clientRev: job.clientRev,
        baseVersionId: job.versionId,
        baselineRunId: job.baselineRunId,
        destinationHeadId: job.destinationHeadId,
        proposalId: job.proposalId,
        policy: context.policy,
        resumeOf: resumeOf(job.input),
        attemptDeadline: job.attemptDeadline,
      },
      own,
      { hard: hard.signal, soft: soft.signal },
      () => reason === 'stale',
    );
    stageSpan = await deps.span.start('job', `${job.kind} attempt ${job.attempt}`, {
      kind: job.kind,
    });

    const run = pipeline(context, deps);
    let outcome: JobOutcome | null = null;
    // Each yielded event is a step boundary: it is appended under ownership, then cancel is honoured.
    while (reason !== 'cancelled') {
      const step = await run.next();
      if (step.done) {
        outcome = step.value;
        break;
      }
      const event = step.value;
      await own((owned) => owned.append(event.type, event.data));
    }
    // A pipeline stopped in the middle of a call reports that it ran out of time, but the user cancelled it.
    if (!outcome || (outcome.status === 'failed' && reason === 'cancelled')) {
      await run.return({ status: 'failed', result: null }).catch(() => undefined);
      await stageSpan.end('ok');
      await finalise({ status: 'cancelled', result: null, error: null });
      return;
    }
    await stageSpan.end(outcome.status === 'failed' ? 'error' : 'ok');
    await finalise(outcomeToFinal(outcome));
  } catch (error) {
    if (reason === 'stale' || error instanceof StaleAttempt) {
      core.log().info({ jobId: job.id, attempt: job.attempt }, 'job attempt lost its lease');
      return;
    }
    if (reason === 'cancelled') {
      await stageSpan?.end('ok').catch(() => undefined);
      await finalise({ status: 'cancelled', result: null, error: null }).catch(() => undefined);
      return;
    }
    const known = error instanceof AppError;
    core.log().warn(
      {
        jobId: job.id,
        attempt: job.attempt,
        error: error instanceof Error ? error.message : 'unknown',
      },
      'job attempt failed',
    );
    await stageSpan?.end('error').catch(() => undefined);
    await finalise({
      status: 'failed',
      result: null,
      error: known
        ? { code: error.code, message: error.message }
        : { code: 'E_INTERNAL', message: 'The job failed unexpectedly.' },
    }).catch(() => undefined);
  } finally {
    clearInterval(renew);
    clearTimeout(wrapUp);
    clearTimeout(deadline);
    active.delete(job.id);
  }
}
