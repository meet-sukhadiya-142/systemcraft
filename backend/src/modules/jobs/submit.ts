import { schema, type Tx } from '@systemcraft/db';
import {
  type AiEffort,
  aiEffortSchema,
  AppError,
  type BasisRequest,
  clampEffort,
  clarificationSchema,
  type ClarificationAnswers,
  type createJobRequestSchema,
  hashCanonical,
  type JobInput,
  type JobStatus,
  jobInputSchema,
  jobStatusSchema,
  sha256Hex,
} from '@systemcraft/domain';
import { checkAnswers as answerIssues } from '@systemcraft/quality';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { callerKey, rateLimited } from '#core/security/rate-limit.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import { fixtureTag } from './fixture-tags.js';
import {
  allowanceOf,
  countsAsAiJob,
  isContinue,
  isReplay,
  KINDS,
  pipelineOf,
  priorityOf,
  resumeOf,
} from './kinds.js';
import type { JobsCore } from './core.js';

const {
  advisorThreads,
  engineRuns,
  graphVersions,
  jobs,
  proposals,
  replayRecordings,
  scenarioSets,
} = schema;

// Module 08 §2.3 "Submit" (CONTRACTS §5.8): validate, check access and rate limits, resolve every pin, then
// one insert that is the transactional outbox. Idempotent per (project, kind, key): the same pinned input
// returns the same job (200); anything else is 409 E_IDEMPOTENCY_CONFLICT. Never budget-gated.

export type ParsedRequest = z.output<typeof createJobRequestSchema>;

interface Pins {
  versionId: string | null;
  baseDocHash: string | null;
  /** The pinned version's engine input hash, for the fixture lookup. */
  versionInputHash: string | null;
  basisId: string | null;
  requirementRev: number | null;
  destinationHeadId: string | null;
  baselineRunId: string | null;
  baselineInputHash: string | null;
  proposalId: string | null;
  /** A review of a proposal: the job that stored it. */
  proposalJobId: string | null;
}

const fieldError = (
  code: 'E_VALIDATION' | 'E_NOT_FOUND' | 'E_PROOF_STALE',
  message: string,
  field: string,
) => new AppError(code, message, { details: [{ field }] });

async function versionOf(tx: Tx, projectId: string, versionId: string, field: string) {
  const [row] = await tx
    .select({
      id: graphVersions.id,
      docHash: graphVersions.docHash,
      inputHash: graphVersions.inputHash,
    })
    .from(graphVersions)
    .where(and(eq(graphVersions.id, versionId), eq(graphVersions.projectId, projectId)));
  if (!row) throw fieldError('E_NOT_FOUND', 'No such version in this project.', field);
  return row;
}

async function proposalOf(tx: Tx, projectId: string, proposalId: string, field: string) {
  const [row] = await tx
    .select()
    .from(proposals)
    .where(and(eq(proposals.id, proposalId), eq(proposals.projectId, projectId)));
  if (!row) throw fieldError('E_NOT_FOUND', 'No such proposal in this project.', field);
  return row;
}

async function resolvePins(
  core: JobsCore,
  tx: Tx,
  project: { id: string; headVersionId: string | null; requirementRev: number | null },
  body: ParsedRequest,
): Promise<Pins> {
  const input = body.input;
  const pins: Pins = {
    versionId: null,
    baseDocHash: null,
    versionInputHash: null,
    basisId: null,
    requirementRev: project.requirementRev,
    destinationHeadId: project.headVersionId,
    baselineRunId: null,
    baselineInputHash: null,
    proposalId: null,
    proposalJobId: null,
  };
  const pinVersion = async (versionId: string | null | undefined, field: string) => {
    const id = versionId ?? project.headVersionId;
    if (!id) return;
    const version = await versionOf(tx, project.id, id, field);
    pins.versionId = version.id;
    pins.baseDocHash = version.docHash;
    pins.versionInputHash = version.inputHash;
  };
  const pinProposal = async (proposalId: string, field: string, states: readonly string[]) => {
    const proposal = await proposalOf(tx, project.id, proposalId, field);
    if (!states.includes(proposal.state)) {
      throw fieldError('E_PROOF_STALE', `The proposal is ${proposal.state}.`, field);
    }
    pins.proposalId = proposal.id;
    // A job naming a proposal pins the proposal's own requirement revision and run (errata 2026-12-19).
    pins.requirementRev = proposal.requirementRev;
    pins.baselineRunId = proposal.runId;
    pins.baselineInputHash = proposal.inputHash;
    pins.baseDocHash = proposal.docHash;
    return proposal;
  };

  /** The design a search starts from: its version, with the surge the request names. The runner evaluates it. */
  const pinBasis = async (basis: BasisRequest) => {
    const { basisId, input: start } = await core.search.basisOf(
      tx,
      project.id,
      basis,
      pins.requirementRev,
      '/input/basis/versionId',
    );
    pins.basisId = basisId;
    pins.baselineInputHash = core.runs.inputHash(start);
  };

  const isVerified = async (): Promise<boolean> => {
    if (!pins.versionInputHash) return false;
    const [run] = await tx
      .select({ id: engineRuns.id })
      .from(engineRuns)
      .where(
        and(eq(engineRuns.projectId, project.id), eq(engineRuns.inputHash, pins.versionInputHash)),
      );
    return run !== undefined;
  };

  switch (input.kind) {
    case 'draft':
      await pinVersion(body.versionId, '/versionId');
      break;
    case 'advise':
      await pinVersion(input.basis?.versionId ?? body.versionId, '/versionId');
      // A verified design is the evidence the answer starts from; without one, only concepts can be answered.
      if (pins.versionId && (await isVerified()))
        await pinBasis(input.basis ?? { versionId: pins.versionId });
      if (input.threadId) {
        const [thread] = await tx
          .select({ id: advisorThreads.id })
          .from(advisorThreads)
          .where(
            and(eq(advisorThreads.id, input.threadId), eq(advisorThreads.projectId, project.id)),
          );
        if (!thread) throw fieldError('E_NOT_FOUND', 'No such advisor thread.', '/input/threadId');
      }
      break;
    case 'review':
      if (input.proposalId) {
        if (body.versionId) {
          throw fieldError('E_VALIDATION', 'A proposal review takes no versionId.', '/versionId');
        }
        const { jobId } = await pinProposal(input.proposalId, '/input/proposalId', [
          'checked',
          'applied',
        ]);
        pins.proposalJobId = jobId;
      } else {
        await pinVersion(body.versionId, '/versionId');
        // The stored run is what the review reads; without one it ends with that reason and no model call.
        if (pins.versionId && (await isVerified())) await pinBasis({ versionId: pins.versionId });
      }
      break;
    case 'report': {
      const [set] = await tx
        .select({ versionId: scenarioSets.versionId })
        .from(scenarioSets)
        .where(
          and(eq(scenarioSets.id, input.scenarioSetId), eq(scenarioSets.projectId, project.id)),
        );
      if (!set) throw fieldError('E_NOT_FOUND', 'No such scenario set.', '/input/scenarioSetId');
      await pinVersion(set.versionId, '/input/scenarioSetId');
      break;
    }
    case 'alternatives':
      if (input.proposalId) {
        if (input.basis) {
          throw fieldError('E_VALIDATION', 'A proposal search takes no basis.', '/input/basis');
        }
        await pinProposal(input.proposalId, '/input/proposalId', ['checked', 'applied']);
      } else {
        await pinVersion(input.basis?.versionId ?? body.versionId, '/input/basis/versionId');
        if (!pins.versionId)
          throw fieldError('E_VALIDATION', 'Save a design first.', '/input/basis/versionId');
        await pinBasis(input.basis ?? { versionId: pins.versionId });
      }
      break;
    case 'architect':
      if (input.mode === 'improve') {
        await pinVersion(input.basis.versionId, '/input/basis/versionId');
        if (!(await isVerified())) {
          throw fieldError(
            'E_VALIDATION',
            'The Architect improves a verified version only.',
            '/input/basis/versionId',
          );
        }
        await pinBasis(input.basis);
      } else if (input.mode === 'from_proposal') {
        const proposal = await pinProposal(input.proposalId, '/input/proposalId', ['checked']);
        if (
          proposal.versionOrigin !== 'ai_draft' &&
          proposal.versionOrigin !== 'reference_template'
        ) {
          throw fieldError('E_VALIDATION', 'The proposal must be a draft.', '/input/proposalId');
        }
      } else if (input.mode === 'continue') {
        await copyPins(core, tx, project.id, input.resumeOf, pins);
      }
      // from_numbers starts from the generic B.1 document of module 13; its baseline is pinned there.
      break;
  }

  if (isReplay(input) && 'replay' in input && input.replay) {
    // Row-level security admits the workspace's own recordings and, for the Judges workspace, published ones.
    const [recording] = await tx
      .select({ kind: replayRecordings.kind })
      .from(replayRecordings)
      .where(eq(replayRecordings.id, input.replay.recordingId));
    if (!recording || recording.kind !== input.kind) {
      throw fieldError('E_NOT_FOUND', 'No such recording.', '/input/replay/recordingId');
    }
  }
  return pins;
}

/** The effort a `continue`'s search was admitted with; the workspace default when it had none. */
async function resumedEffort(tx: Tx, resumeOf: string, fallback: unknown): Promise<AiEffort> {
  const [source] = await tx.select().from(jobs).where(eq(jobs.id, resumeOf));
  const parsed = aiEffortSchema.safeParse(
    z.record(z.string(), z.unknown()).parse(source?.config ?? {})['ai.effort'],
  );
  return parsed.success ? parsed.data : aiEffortSchema.parse(fallback);
}

/** A `continue` job copies every pin of the INCOMPLETE search it resumes (CONTRACTS §5.8). */
async function copyPins(core: JobsCore, tx: Tx, projectId: string, resumeOf: string, pins: Pins) {
  await core.search.resumable(tx, projectId, resumeOf);
  const [source] = await tx.select().from(jobs).where(eq(jobs.id, resumeOf));
  if (!source) throw fieldError('E_NOT_FOUND', 'No such job.', '/input/resumeOf');
  Object.assign(pins, {
    versionId: source.versionId,
    requirementRev: source.requirementRev,
    proposalId: source.proposalId,
    basisId: source.basisId,
    baselineRunId: source.baselineRunId,
    baselineInputHash: source.baselineInputHash,
    destinationHeadId: source.destinationHeadId,
  });
}

const clarifiedSchema = z.looseObject({
  result: z.looseObject({
    type: z.literal('clarification'),
    clarification: clarificationSchema,
  }),
});

/**
 * Draft answers must fit the clarification that job raised for this exact text (CONTRACTS §5.8). A clarification can
 * follow another one, so the answers its own job was given come along: the user never answers a question twice.
 */
async function withEarlierAnswers(
  tx: Tx,
  projectId: string,
  requirement: string,
  answers: ClarificationAnswers,
): Promise<ClarificationAnswers> {
  const [source] = await tx
    .select({ kind: jobs.kind, input: jobs.input, resultRef: jobs.resultRef })
    .from(jobs)
    .where(and(eq(jobs.id, answers.sourceJobId), eq(jobs.projectId, projectId)));
  const raised = clarifiedSchema.safeParse(source?.resultRef);
  if (
    source?.kind !== 'draft' ||
    !raised.success ||
    raised.data.result.clarification.textHash !== sha256Hex(requirement.normalize('NFC'))
  ) {
    throw fieldError(
      'E_VALIDATION',
      'The answers do not belong to the clarification raised for this text.',
      '/input/answers',
    );
  }
  const issues = answerIssues(raised.data.result.clarification, answers);
  if (issues.length > 0) {
    throw new AppError('E_VALIDATION', 'The answers do not fit the questions.', {
      details: issues.map(({ field, message }) => ({
        field: `/input/answers${field ?? ''}`,
        message,
      })),
    });
  }
  const before = jobInputSchema.parse(source.input);
  const earlier = before.kind === 'draft' ? (before.answers?.items ?? []) : [];
  const answered = new Set(answers.items.map((i) => i.itemId));
  return {
    ...answers,
    items: [...earlier.filter((i) => !answered.has(i.itemId)), ...answers.items],
  };
}

/** A simulated proposal is reviewed by its own scenario: nothing in the design itself names one. */
async function tagOf(tx: Tx, jobId: string | null): Promise<string | undefined> {
  if (!jobId) return undefined;
  const [job] = await tx.select({ tags: jobs.tags }).from(jobs).where(eq(jobs.id, jobId));
  return job?.tags.find((t) => t.startsWith('fixture:'));
}

export interface Submitted {
  created: boolean;
  jobId: string;
  status: JobStatus;
}

export async function submitJob(
  core: JobsCore,
  c: RequestContext,
  body: ParsedRequest,
): Promise<Submitted> {
  const replay = isReplay(body.input);
  if (!replay && !pipelineOf(core.pipelines, body.input)) {
    throw new AppError(
      'E_UNAVAILABLE',
      `${body.input.kind} jobs are not available in this release yet.`,
      {
        details: [{ field: '/kind' }],
      },
    );
  }
  const aiJob = countsAsAiJob(body.input);
  // Only a new job counts against the AI job limit: a retry with the same idempotency key returns its job
  // even at the limit (AI-02), so the limit is checked once the key is known to be unused.
  const refuseWhenLimited = () => {
    const retry = core.ctx.limiters.aiJobs.check(callerKey(c), c.workspace.id, {
      perUser: c.config['limits.aiJobsPerUserPer10Min'],
      perWorkspace: c.config['limits.aiJobsPerWorkspacePer10Min'],
    });
    if (retry > 0) throw rateLimited(retry);
  };
  // Jobs of the Judges workspace are demo jobs (GD-21); clients cannot set tags.
  const demo = c.workspace.kind === 'demo';

  const submitted = await tenantDb(
    core.ctx,
    c,
  )(async (tx): Promise<Submitted> => {
    const { project } = await requireProject(tx, c, body.projectId, 'run_job');
    if (aiJob) {
      const [earlier] = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          and(
            eq(jobs.projectId, project.id),
            eq(jobs.kind, body.input.kind),
            eq(jobs.idempotencyKey, body.idempotencyKey),
          ),
        );
      if (!earlier) refuseWhenLimited();
    }
    const input: JobInput =
      body.input.kind === 'draft' && body.input.answers
        ? {
            ...body.input,
            answers: await withEarlierAnswers(
              tx,
              project.id,
              body.input.requirement,
              body.input.answers,
            ),
          }
        : body.input;
    const pins = await resolvePins(core, tx, project, body);
    // KEY-03: an AI job pins the workspace's active choice now; it never switches keys later.
    const keyPin =
      !replay && KINDS[input.kind].usesLlm
        ? await core.keys.pin(tx, c.workspace.id)
        : { keySource: 'platform' as const, credentialId: null };
    const inputHash = hashCanonical({
      input,
      baseDocHash: pins.baseDocHash,
      basisId: pins.basisId,
      baselineInputHash: pins.baselineInputHash,
      requirementRev: pins.requirementRev,
    });
    const tags = [
      ...(demo ? ['demo'] : []),
      // A job on a workspace key calls that provider; only platform jobs replay the fixtures.
      ...(core.ctx.env.llm.transport === 'fixture' && !replay && keyPin.keySource === 'platform'
        ? [
            (await tagOf(tx, pins.proposalJobId)) ??
              (await fixtureTag(
                core.fixtures,
                input.kind,
                'requirement' in input
                  ? input.requirement
                  : 'question' in input
                    ? (input.question ?? null)
                    : null,
                pins.versionInputHash,
              )),
          ]
        : []),
    ];
    const jobId = newId('job');
    // The effort the job may use: its request's, else the workspace's, capped by the platform ceiling.
    // Follow-ups copy this snapshot, so the automatic review and alternatives inherit it.
    const resume = resumeOf(input);
    const config =
      KINDS[input.kind].usesLlm && !isContinue(input)
        ? {
            ...c.config,
            'ai.effort': clampEffort(
              'effort' in input && input.effort ? input.effort : c.config['ai.effort'],
              c.config['ai.maxEffort'],
            ),
          }
        : resume
          ? // A `continue` resumes a search: it shows the effort that search was admitted with,
            // whatever the workspace default is now.
            { ...c.config, 'ai.effort': await resumedEffort(tx, resume, c.config['ai.effort']) }
          : c.config;
    const inserted = await tx
      .insert(jobs)
      .values({
        id: jobId,
        projectId: project.id,
        versionId: pins.versionId,
        kind: input.kind,
        status: 'queued',
        input,
        inputHash,
        idempotencyKey: body.idempotencyKey,
        basisId: pins.basisId,
        requirementRev: pins.requirementRev,
        clientRev: body.clientRev ?? null,
        baselineInputHash: pins.baselineInputHash,
        baselineRunId: pins.baselineRunId,
        destinationHeadId: pins.destinationHeadId,
        proposalId: pins.proposalId,
        remaining: allowanceOf(input),
        config,
        keySource: keyPin.keySource,
        credentialId: keyPin.credentialId,
        priority: priorityOf(tags),
        tags,
      })
      .onConflictDoNothing({ target: [jobs.projectId, jobs.kind, jobs.idempotencyKey] })
      .returning({ id: jobs.id });

    if (inserted.length === 0) {
      const [existing] = await tx
        .select({ id: jobs.id, inputHash: jobs.inputHash, status: jobs.status })
        .from(jobs)
        .where(
          and(
            eq(jobs.projectId, project.id),
            eq(jobs.kind, input.kind),
            eq(jobs.idempotencyKey, body.idempotencyKey),
          ),
        );
      if (!existing || existing.inputHash !== inputHash) {
        throw new AppError(
          'E_IDEMPOTENCY_CONFLICT',
          'This idempotency key was used for a different job.',
          { details: [{ field: '/idempotencyKey' }] },
        );
      }
      return { created: false, jobId: existing.id, status: jobStatusSchema.parse(existing.status) };
    }

    // An advise job without a thread starts one, so every answer it writes has a home.
    if (input.kind === 'advise' && !input.threadId) {
      const threadId = newId('thr');
      await tx.insert(advisorThreads).values({ id: threadId, projectId: project.id });
      await tx
        .update(jobs)
        .set({ input: { ...input, threadId } })
        .where(eq(jobs.id, jobId));
    }
    return { created: true, jobId, status: 'queued' };
  });

  if (submitted.created) {
    if (aiJob) core.ctx.limiters.aiJobs.hit(callerKey(c), c.workspace.id);
    core.wake();
  }
  return submitted;
}
