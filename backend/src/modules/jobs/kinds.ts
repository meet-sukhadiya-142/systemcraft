import type { JobInput, JobKind, Pipeline, SettingKey, WorkAllowance } from '@systemcraft/domain';

// Module 08 §2.3: per job kind, its queue, whether it makes model calls, its work allowance and the setting
// that pins its attempt deadline (ARCHITECTURE §7.4, §10.8; module 07 `jobs.<kind>.maxDurationSec`).

export const QUEUES = { llm: 'jobs.llm', alt: 'jobs.alt' } as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface KindSpec {
  queue: QueueName;
  /** LLM-using kinds are rate-limited at submission (not alternatives, continue or replays). */
  usesLlm: boolean;
  /** Charged at dispatch and kept across attempts, so a recovered job never does more work. */
  allowance: WorkAllowance;
  durationKey: SettingKey;
}

/**
 * Allowances: the Architect's are A§10.8's (4 LLM calls plus 2 repairs, 256 topologies); the others follow
 * their pipeline steps in A§10.5 (draft: extract, topology and explanation; a fourth
 * call would let a draft over its budget ask the model for a cheaper one, AIA-11; advise: plan and answer; report,
 * review: one call), each with A§10.5's two repairs (D-09).
 */
export const KINDS: Readonly<Record<JobKind, KindSpec>> = {
  draft: {
    queue: QUEUES.llm,
    usesLlm: true,
    allowance: { llmCalls: 3, repairs: 2, searchEvaluations: 0 },
    durationKey: 'jobs.draft.maxDurationSec',
  },
  advise: {
    queue: QUEUES.llm,
    usesLlm: true,
    // Enough evaluations for `findCheaper` on a small design, and few enough to leave time for the answer.
    allowance: { llmCalls: 2, repairs: 2, searchEvaluations: 64 },
    durationKey: 'jobs.advise.maxDurationSec',
  },
  report: {
    queue: QUEUES.llm,
    usesLlm: true,
    allowance: { llmCalls: 1, repairs: 2, searchEvaluations: 0 },
    durationKey: 'jobs.report.maxDurationSec',
  },
  architect: {
    queue: QUEUES.llm,
    usesLlm: true,
    allowance: { llmCalls: 4, repairs: 2, searchEvaluations: 256 },
    durationKey: 'jobs.architect.maxDurationSec',
  },
  review: {
    queue: QUEUES.llm,
    usesLlm: true,
    allowance: { llmCalls: 1, repairs: 2, searchEvaluations: 0 },
    durationKey: 'jobs.review.maxDurationSec',
  },
  alternatives: {
    queue: QUEUES.alt,
    usesLlm: false,
    allowance: { llmCalls: 0, repairs: 0, searchEvaluations: 256 },
    durationKey: 'jobs.alternatives.maxDurationSec',
  },
};

/** An Architect `continue` resumes a search with no model calls, on the alternatives queue. */
export const isContinue = (input: JobInput) =>
  input.kind === 'architect' && input.mode === 'continue';

/** The job a `continue` resumes. */
export const resumeOf = (input: JobInput): string | null =>
  input.kind === 'architect' && input.mode === 'continue' ? input.resumeOf : null;

/** The pipeline of a job: a `continue` has its own, whatever kind of job it resumes. */
export const pipelineOf = (
  pipelines: Partial<Record<JobKind | 'continue', Pipeline>>,
  input: JobInput,
): Pipeline | undefined => pipelines[isContinue(input) ? 'continue' : input.kind];

export const isReplay = (input: JobInput): boolean => 'replay' in input && Boolean(input.replay);

/** A `continue` resumes the search frontier only: no model calls, the search allowance of its kind. */
export function allowanceOf(input: JobInput): WorkAllowance {
  const base = KINDS[input.kind].allowance;
  return isContinue(input)
    ? { llmCalls: 0, repairs: 0, searchEvaluations: base.searchEvaluations }
    : base;
}

export function queueOf(input: JobInput): QueueName {
  return isContinue(input) ? QUEUES.alt : KINDS[input.kind].queue;
}

/** Whether a submission counts against the AI job rate limits (module 08 §2.3, submit step 3). */
export const countsAsAiJob = (input: JobInput) =>
  KINDS[input.kind].usesLlm && !isContinue(input) && !isReplay(input);

/** Demo-tagged jobs (the Judges workspace, GD-21) are dispatched first. */
export const priorityOf = (tags: readonly string[]) => (tags.includes('demo') ? 10 : 0);
