import { z } from 'zod';
import { ErrorCodeSchema } from '../errors.js';
import {
  BasisId,
  JobId,
  LedgerId,
  ProjectId,
  PromptRecordId,
  ProposalId,
  RecordingId,
  RunId,
  ScenarioSetId,
  Sha256Hex,
  SpanId,
  ThreadId,
  TraceId,
  VersionId,
} from '../ids.js';
import { RequirementText } from '../text.js';
import { DateOrTimestamp, DecimalString, MicroUsd, Revision, Timestamp } from './common.js';
import {
  ArchitectureDoc,
  Constraints,
  EngineInput,
  InputOrigins,
  MoveId,
  Workload,
} from './graph.js';
import { TaskId, TraitId } from './knowledge.js';
import {
  CandidateEvent,
  Certificate,
  CoverageRecord,
  PolicyContext,
  SearchLock,
  SearchResult,
  SearchScope,
  SpaceRequest,
} from './optimizer.js';
import {
  AdvisorMessage,
  Clarification,
  ClarificationAnswers,
  ComputedFinding,
  ConfirmedRequirement,
  DecisionReport,
  LlmFailureStatus,
  LlmOrigin,
  RequirementSpec,
} from './ai.js';
import {
  BasisRequest,
  BlockedOption,
  OptionKind,
  OptionPatch,
  ScenarioBasis,
  ScenarioSetEvidence,
  SurgeRequest,
} from './scenarios.js';

// CONTRACTS §3.8 jobs, events, traces and budget.

const Id = z.string().min(1);
const Count = z.number().int().nonnegative();
/** Gate details carry engine issue and grounding codes, so their code stays a free string. */
const Message = z.strictObject({ code: Id, message: z.string() });
/** A job's own error: a code registered in CONTRACTS §4. */
const JobError = z.strictObject({ code: ErrorCodeSchema, message: z.string() });

export const JOB_KINDS = [
  'draft',
  'advise',
  'report',
  'architect',
  'review',
  'alternatives',
] as const;
export const JobKind = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof JobKind>;

export const JobStatus = z.enum([
  'queued',
  'running',
  'succeeded',
  'degraded',
  'failed',
  'blocked',
  'cancelled',
]);
export type JobStatus = z.infer<typeof JobStatus>;

/** Replays a recorded, verified live run; never falls back to a live call (§5.13). */
export const ReplayRef = z.strictObject({ recordingId: RecordingId });
export type ReplayRef = z.infer<typeof ReplayRef>;

export const PinnedMove = z.strictObject({ moveId: MoveId, targetIds: z.array(Id) });
export type PinnedMove = z.infer<typeof PinnedMove>;

const replay = { replay: ReplayRef.optional() };

export const ArchitectJobInput = z.discriminatedUnion('mode', [
  z.strictObject({
    kind: z.literal('architect'),
    mode: z.literal('improve'),
    basis: BasisRequest,
    space: SpaceRequest.optional(),
    pinnedMove: PinnedMove.optional(),
    ...replay,
  }),
  /** Runs on a draft's checked proposal, which the UI submits automatically (A§10.8). */
  z.strictObject({
    kind: z.literal('architect'),
    mode: z.literal('from_proposal'),
    proposalId: ProposalId,
    space: SpaceRequest.optional(),
    ...replay,
  }),
  /** Generic B.1. */
  z.strictObject({
    kind: z.literal('architect'),
    mode: z.literal('from_numbers'),
    workload: Workload,
    constraints: Constraints,
    space: SpaceRequest.optional(),
  }),
  /** jobId of an INCOMPLETE search; same scope, no model calls; inherits its pins and stored policy (§3.5). */
  z.strictObject({ kind: z.literal('architect'), mode: z.literal('continue'), resumeOf: JobId }),
]);
export type ArchitectJobInput = z.infer<typeof ArchitectJobInput>;

export const JobInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('draft'),
    requirement: RequirementText,
    answers: ClarificationAnswers.optional(),
    ...replay,
  }),
  z.strictObject({
    kind: z.literal('advise'),
    threadId: ThreadId.optional(),
    /** ≤ 2,000 code points (E_TEXT_LIMIT), like a requirement. */
    question: RequirementText.min(1),
    basis: BasisRequest.optional(),
    ...replay,
  }),
  z.strictObject({
    kind: z.literal('report'),
    scenarioSetId: ScenarioSetId,
    question: RequirementText.optional(),
    ...replay,
  }),
  ArchitectJobInput,
  /** With proposalId, reviews that stored, checked proposal under its stored policy (errata 2026-12-19). */
  z.strictObject({ kind: z.literal('review'), proposalId: ProposalId.optional(), ...replay }),
  /** Deterministic; never budget-gated. */
  z.strictObject({
    kind: z.literal('alternatives'),
    basis: BasisRequest.optional(),
    proposalId: ProposalId.optional(),
  }),
]);
export type JobInput = z.infer<typeof JobInput>;

export const VersionOrigin = z.enum([
  'ai_draft',
  'reference_template',
  'ai_architect',
  'reviewer_fix',
]);
export type VersionOrigin = z.infer<typeof VersionOrigin>;

export const ReadyToApply = z.strictObject({
  proposalId: ProposalId,
  proposedVersionDoc: ArchitectureDoc,
  diffSummary: z.string(),
  /** Copied to the version on apply. */
  versionOrigin: VersionOrigin,
  /** Copied to graph_versions.input_origins. */
  inputOrigins: InputOrigins,
  /** The version it was derived from, if any. */
  baseVersionId: VersionId.nullable(),
  /** Architect: the pinned baseline run (JobContext.baseline). */
  baselineRunId: RunId.nullable(),
  /** The head it may be applied onto (§5.8 drift). */
  destinationHeadVersionId: VersionId,
  /** Architect improve: the proof's basis. */
  basisId: BasisId.nullable(),
  /** Drafts and from_proposal [GD-22]. */
  proposedRequirement: z
    .strictObject({ spec: RequirementSpec, traits: z.array(TraitId) })
    .optional(),
});
export type ReadyToApply = z.infer<typeof ReadyToApply>;

export const ProposalCheck = z.strictObject({ gate: Id, status: z.enum(['pass', 'warn']) });
export type ProposalCheck = z.infer<typeof ProposalCheck>;

/** Stored once and applied at most once; apply inserts the only graph version. */
export const Proposal = z
  .strictObject({
    proposalId: ProposalId,
    jobId: JobId,
    state: z.enum(['checked', 'applied', 'superseded']),
    readyToApply: ReadyToApply,
    checks: z.array(ProposalCheck),
    appliedVersionId: VersionId.nullable(),
  })
  .superRefine((proposal, ctx) => {
    if (proposal.state === 'applied' && proposal.appliedVersionId === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'An applied proposal names its version',
        path: ['appliedVersionId'],
      });
    }
    if (proposal.state === 'checked' && proposal.appliedVersionId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'A checked proposal is not applied yet',
        path: ['appliedVersionId'],
      });
    }
  });
export type Proposal = z.infer<typeof Proposal>;

/** What a pipeline hands saveProposal (§8): the proposal, its check run and the effective policy it ran under. */
export const ProposalRecord = ReadyToApply.extend({
  checks: z.array(ProposalCheck),
  checkRunId: RunId,
  policy: PolicyContext,
});
export type ProposalRecord = z.infer<typeof ProposalRecord>;

export const JobResult = z
  .strictObject({
    type: z.enum(['version', 'advisor_message', 'report', 'findings', 'search', 'clarification']),
    /** For a clarification: its clarificationId. */
    id: Id,
    clarification: Clarification.optional(),
  })
  .superRefine((result, ctx) => {
    const isClarification = result.type === 'clarification';
    if (isClarification !== (result.clarification !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'clarification is present exactly when type is clarification',
        path: ['clarification'],
      });
    } else if (
      result.clarification !== undefined &&
      result.clarification.clarificationId !== result.id
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'id must equal clarification.clarificationId',
        path: ['id'],
      });
    }
  });
export type JobResult = z.infer<typeof JobResult>;

export const Job = z.strictObject({
  jobId: JobId,
  projectId: ProjectId,
  versionId: VersionId.nullable(),
  kind: JobKind,
  status: JobStatus,
  stage: z.string().nullable(),
  progress: z.strictObject({ done: Count, total: Count.nullable() }).nullable(),
  /** Derived from linked spans. */
  origin: z.enum(['none', 'fixture', 'live', 'replay', 'mixed']),
  /** Sum of this job's ledger rows; null if any is unknown. */
  llmCostMicroUsd: MicroUsd.nullable(),
  /** Drafts and Architect results. */
  proposal: Proposal.nullable(),
  result: JobResult.nullable(),
  /** Pinned at submission [GD-22]. */
  basisId: BasisId.nullable(),
  requirementRev: Revision.nullable(),
  /** The wire basis the job was submitted with (input.basis). */
  basis: BasisRequest.nullable(),
  baselineRunId: RunId.nullable(),
  destinationHeadVersionId: VersionId.nullable(),
  /** Current attempt (part of the ownership check, module 08, job system). */
  attempt: Count,
  search: SearchResult.optional(),
  error: JobError.nullable(),
  createdAt: Timestamp,
  startedAt: Timestamp.nullable(),
  finishedAt: Timestamp.nullable(),
});
export type Job = z.infer<typeof Job>;

export const JobOutcome = z.strictObject({
  status: z.enum(['succeeded', 'degraded', 'failed', 'blocked']),
  result: JobResult.nullable(),
  search: SearchResult.optional(),
  error: JobError.optional(),
});
export type JobOutcome = z.infer<typeof JobOutcome>;

export const GATES = [
  'G0',
  'G1',
  'G2',
  'G3',
  'G4',
  'G5',
  'G6',
  'G7',
  'G8',
  'G9',
  'G10',
  'R1',
] as const;
export const Gate = z.enum(GATES);
export type Gate = z.infer<typeof Gate>;

const Seq = z.number().int().nonnegative();

const stageEvent = {
  type: z.literal('stage'),
  data: z.strictObject({ stage: Id, label: z.string(), index: Count, total: Count }),
};
const progressEvent = {
  type: z.literal('progress'),
  data: z.strictObject({ done: Count, total: Count.nullable(), unit: z.string() }),
};
const gateEvent = {
  type: z.literal('gate'),
  data: z.strictObject({
    gate: Gate,
    status: z.enum(['pass', 'fail', 'warn', 'repaired', 'degraded']),
    details: z.array(Message),
  }),
};
const partialResultEvent = {
  type: z.literal('partial_result'),
  data: z.strictObject({
    kind: z.enum(['proposal', 'claims', 'search_progress', 'findings']),
    ref: Id,
  }),
};
const errorEvent = {
  type: z.literal('error'),
  data: z.strictObject({ code: ErrorCodeSchema, message: z.string(), retryable: z.boolean() }),
};

export const JobEvent = z.discriminatedUnion('type', [
  z.strictObject({ ...stageEvent, seq: Seq }),
  z.strictObject({ ...progressEvent, seq: Seq }),
  z.strictObject({
    type: z.literal('llm_call'),
    seq: Seq,
    data: z.strictObject({
      spanId: SpanId,
      task: TaskId,
      model: Id,
      origin: LlmOrigin,
      attempt: Count,
      status: z.union([z.literal('ok'), LlmFailureStatus]),
      tokensIn: Count.nullable(),
      tokensOut: Count.nullable(),
      costMicroUsd: MicroUsd.nullable(),
      cached: z.boolean(),
      latencyMs: z.number().nonnegative(),
    }),
  }),
  z.strictObject({
    type: z.literal('engine_run'),
    seq: Seq,
    data: z.strictObject({
      runId: RunId,
      inputHash: Sha256Hex,
      resultHash: Sha256Hex,
      verdict: z.enum(['FEASIBLE', 'INFEASIBLE', 'UNAVAILABLE']),
      totalMicroUsd: MicroUsd.nullable(),
    }),
  }),
  z.strictObject({ ...gateEvent, seq: Seq }),
  z.strictObject({ type: z.literal('candidate'), seq: Seq, data: CandidateEvent }),
  z.strictObject({ ...partialResultEvent, seq: Seq }),
  z.strictObject({
    type: z.literal('result'),
    seq: Seq,
    data: z.strictObject({ result: JobResult, search: SearchResult.optional() }),
  }),
  z.strictObject({ ...errorEvent, seq: Seq }),
  z.strictObject({
    type: z.literal('done'),
    seq: Seq,
    data: z.strictObject({
      status: z.enum(['succeeded', 'degraded', 'failed', 'blocked', 'cancelled']),
    }),
  }),
]);
export type JobEvent = z.infer<typeof JobEvent>;

/**
 * What a pipeline may yield (finding N3). The runner assigns `seq`; `llm_call`, `engine_run` and `candidate` are appended
 * by the adapter that stores the underlying row, and `result` and `done` by finalise.
 */
export const PipelineEvent = z.discriminatedUnion('type', [
  z.strictObject(stageEvent),
  z.strictObject(progressEvent),
  z.strictObject(gateEvent),
  z.strictObject(partialResultEvent),
  z.strictObject(errorEvent),
]);
export type PipelineEvent = z.infer<typeof PipelineEvent>;

export const TraceSpan = z.strictObject({
  spanId: SpanId,
  traceId: TraceId,
  parentId: SpanId.nullable(),
  jobId: JobId.nullable(),
  /** The job attempt (module 08, job system ownership); `llm.attempt` counts attempts within one model call. */
  attempt: Count.nullable(),
  kind: z.enum([
    'http',
    'engine',
    'scenario',
    'gate',
    'retrieval',
    'llm',
    'candidate',
    'render',
    'job',
  ]),
  name: Id,
  startedAt: Timestamp,
  /** null = still open, or the process died. */
  endedAt: Timestamp.nullable(),
  status: z.enum(['open', 'ok', 'error', 'abandoned']),
  attrs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  llm: z
    .strictObject({
      origin: LlmOrigin,
      model: Id,
      promptVersion: Id,
      promptHash: Sha256Hex,
      /** Restricted, redacted prompt record (llm_prompts), project-scoped. */
      promptRef: PromptRecordId.nullable(),
      /** The reservation that paid for this attempt. */
      ledgerId: LedgerId.nullable(),
      tokensIn: Count.nullable(),
      tokensOut: Count.nullable(),
      costMicroUsd: MicroUsd.nullable(),
      cacheHit: z.boolean(),
      /** The attempt within this model call (transport retries and fallbacks), not the job attempt. */
      attempt: Count,
      /** x-litellm-model-group: the name the client asked for, not the upstream model. */
      servedModel: z.string().nullable(),
      /** x-litellm-model-id. */
      servedDeploymentId: z.string().nullable(),
      attemptedRetries: Count.nullable(),
      attemptedFallbacks: Count.nullable(),
      /** proxy = x-litellm-response-cost; null = unknown. */
      costSource: z.enum(['proxy', 'usage_rates']).nullable(),
    })
    .optional(),
});
export type TraceSpan = z.infer<typeof TraceSpan>;

const sourced = { source: Id, confirmedAt: DateOrTimestamp };

/**
 * ai/llm/config/rates.json. Rates alone never authorise a paid call (module 09, LLM client specification). Rates and caps are decimal strings
 * (CONTRACTS §2 Money): USD per million tokens × tokens is micro-USD, computed and rounded up once in decimal arithmetic.
 */
export const RatesCard = z.strictObject({
  version: Id,
  /** The allowance for estimates only (2,048), never a bound. */
  estimateOverheadTokens: Count,
  models: z.record(
    z.string(),
    z.strictObject({
      rate: z
        .strictObject({
          inputUsdPerMTok: DecimalString,
          outputUsdPerMTok: DecimalString,
          ...sourced,
        })
        .nullable(),
      billingBound: z
        .strictObject({
          /** Billed input tokens per attempt ≤ request bytes + overheadTokens. */
          overheadTokens: Count,
          /** Most billable attempts per call, the proxy's own retries and fallbacks included. */
          maxAttempts: z.number().int().positive(),
          /** Every model the proxy may answer with; the reservation uses their highest rates. */
          servedBy: z.tuple([Id], Id),
          ...sourced,
        })
        .nullable(),
    }),
  ),
  /** failClosed: LiteLLM's reservation plus fail_closed_budget_enforcement. */
  hardCaps: z
    .discriminatedUnion('mode', [
      z.strictObject({
        mode: z.literal('per_class'),
        probeUsd: DecimalString,
        nonDemoUsd: DecimalString,
        demoUsd: DecimalString,
        failClosed: z.literal(true),
        ...sourced,
      }),
      z.strictObject({
        mode: z.literal('single_key'),
        capUsd: DecimalString,
        failClosed: z.literal(true),
        ...sourced,
      }),
    ])
    .nullable(),
  /** Without the organisers' confirmation an omitted attempt-count header is unknown, never 0. */
  proxyHeaders: z
    .strictObject({ omittedAttemptCountsMeanZero: z.literal(true), ...sourced })
    .nullable(),
});
export type RatesCard = z.infer<typeof RatesCard>;

export const BUDGET_LIMIT_MICRO_USD = 10_000_000;
export const DEMO_RESERVE_MICRO_USD = 1_500_000;
export const BUDGET_THRESHOLDS = { warn: 0.6, nonDemoBlock: 0.85 } as const;

export const BudgetSummary = z.strictObject({
  limitMicroUsd: z.literal(BUDGET_LIMIT_MICRO_USD),
  spentMicroUsd: MicroUsd,
  reservedMicroUsd: MicroUsd,
  unknownUsageCalls: Count,
  demoReserveMicroUsd: z.literal(DEMO_RESERVE_MICRO_USD),
  thresholds: z.strictObject({
    warn: z.literal(BUDGET_THRESHOLDS.warn),
    nonDemoBlock: z.literal(BUDGET_THRESHOLDS.nonDemoBlock),
  }),
  /** 'unreconciled' until the T1 opening entry exists. */
  state: z.enum(['ok', 'warn', 'demo_only', 'blocked', 'unreconciled']),
  /** Informational: the opening row is already counted once in the sums. */
  openingMicroUsd: MicroUsd.nullable(),
  ratesConfirmed: z.boolean(),
  /** An uncleared settled cost above its reservation; paid calls held (E_BOUND_EXCEEDED). */
  boundExceeded: z.boolean(),
  /** Last x-litellm-key-spend seen, for reconciliation only. */
  gatewayKeySpendMicroUsd: MicroUsd.nullable(),
  byModel: z.array(z.strictObject({ model: Id, calls: Count, costMicroUsd: MicroUsd })),
  byKind: z.array(
    z.strictObject({ kind: z.enum([...JOB_KINDS, 'probe']), calls: Count, costMicroUsd: MicroUsd }),
  ),
});
export type BudgetSummary = z.infer<typeof BudgetSummary>;

/** The evidence a recording cites, so a fresh judge project re-verifies and re-stores everything locally (§5.13). */
export const ReplayEvidence = z.strictObject({
  /** Re-evaluated on replay (pure, free); hashes must match. */
  runs: z.array(
    z.strictObject({ inputHash: Sha256Hex, resultHash: Sha256Hex, input: EngineInput }),
  ),
  /** Re-stored with new IDs and remapped run IDs. */
  scenarioSets: z.array(ScenarioSetEvidence),
  search: z
    .strictObject({
      scope: SearchScope,
      coverage: CoverageRecord,
      certificate: Certificate.optional(),
    })
    .optional(),
  /** The check run is the evidence run with checkRunInputHash (§5.13 step 4). */
  proposal: ReadyToApply.extend({
    checks: z.array(ProposalCheck),
    checkRunInputHash: Sha256Hex,
    policy: PolicyContext,
  }).optional(),
  report: DecisionReport.optional(),
  message: AdvisorMessage.optional(),
  /** Stored with the replay job's own target. */
  findings: z.array(ComputedFinding).optional(),
});
export type ReplayEvidence = z.infer<typeof ReplayEvidence>;

/** Everything that defines the question and no IDs: a fresh sample copy can match, a different question cannot. */
export const ReplayDigestInput = z.strictObject({
  kind: JobKind,
  mode: z.string().optional(),
  /** NFC-normalised, trimmed, whitespace-collapsed, lower-cased. */
  text: z.string().optional(),
  baseDocHash: Sha256Hex.nullable(),
  surge: SurgeRequest.nullable(),
  /** In order. */
  options: z
    .array(
      z.strictObject({
        kind: OptionKind,
        docHash: Sha256Hex.nullable(),
        patch: OptionPatch.nullable(),
        blocked: BlockedOption.nullable(),
      }),
    )
    .optional(),
  compareTarget: z.strictObject({ docHash: Sha256Hex, surge: SurgeRequest.nullable() }).optional(),
  pinnedMove: PinnedMove.optional(),
  space: z
    .strictObject({ request: SpaceRequest, spaceDigest: Sha256Hex, locks: z.array(SearchLock) })
    .optional(),
  /** The resolved requirement content. */
  requirement: z
    .strictObject({ specHash: Sha256Hex, traits: z.array(TraitId), confirmed: z.boolean() })
    .nullable(),
  answers: ClarificationAnswers.shape.items.optional(),
  promptVersion: Id,
  schemaVersions: z.record(z.string(), z.string()),
  bundleDigests: z.record(z.string(), z.string()),
});
export type ReplayDigestInput = z.infer<typeof ReplayDigestInput>;

/** 'judge' only through the publish route (§5.13). */
export const RecordingVisibility = z.enum(['team', 'judge']);
export type RecordingVisibility = z.infer<typeof RecordingVisibility>;

/** The release a recording was made on; replay requires the running release to equal it. */
export const ReplayRelease = z.strictObject({
  imageId: Id,
  bundleDigests: z.record(z.string(), z.string()),
  promptVersion: Id,
});
export type ReplayRelease = z.infer<typeof ReplayRelease>;

/** [GD] A verified live run recorded for replay; usable from judge projects only after an explicit publish. */
export const ReplayRecording = z
  .strictObject({
    recordingId: RecordingId,
    projectId: ProjectId,
    kind: JobKind,
    label: z.string().min(1),
    sourceJobId: JobId,
    visibility: RecordingVisibility,
    publishedAt: Timestamp.nullable(),
    release: ReplayRelease,
    /** SHA-256 of the canonical ReplayDigestInput. */
    inputDigest: Sha256Hex,
    /** Validated events only, as streamed live; IDs rewritten on replay. */
    events: z.array(JobEvent),
    result: JobResult.nullable(),
    evidence: ReplayEvidence,
    traceId: TraceId,
    createdAt: Timestamp,
  })
  .refine((recording) => (recording.visibility === 'judge') === (recording.publishedAt !== null), {
    message: 'A recording is published exactly when it is visible to judges',
    path: ['publishedAt'],
  });
export type ReplayRecording = z.infer<typeof ReplayRecording>;

/** The subset of AbortSignal a pipeline uses; core/domain has no DOM or Node types. */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason: unknown;
  throwIfAborted(): void;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** [GD] What the runner hands to a pipeline (§8, module 08, job system). */
export type JobContext = {
  jobId: string;
  projectId: string;
  kind: JobKind;
  input: JobInput;
  tags: string[];
  baseVersionId: string | null;
  basis: ScenarioBasis | null;
  /** The pinned revision (null = none). */
  requirementRev: number | null;
  requirement: ConfirmedRequirement | null;
  /** Built for this job from that revision and its locks (§3.5). */
  policy: PolicyContext;
  /** A job bound to a stored proposal: its own doc, run and stored policy, never the project's current requirement. */
  proposal: {
    proposalId: string;
    doc: ArchitectureDoc;
    inputHash: string;
    runId: string;
    policyDigest: string;
  } | null;
  /** Architect only: the canonical starting point, stored as a run before the job starts. Never a version. */
  baseline: {
    input: EngineInput;
    inputHash: string;
    runId: string;
    source: 'basis' | 'proposal' | 'generic_b1';
  } | null;
  /** The project head pinned at submission (apply target). */
  destinationHeadVersionId: string | null;
  attempt: number;
  /** ISO times; see module 08, job system for the recovery rule. */
  attemptDeadline: string;
  jobDeadline: string;
  /** Charged at dispatch, kept across attempts. */
  remaining: { llmCalls: number; repairs: number; searchEvaluations: number };
  /** Completed step IDs and their stored results. */
  checkpoint: Record<string, unknown>;
  /** Aborted on cancel, lost ownership or deadline. */
  signal: AbortSignalLike;
};
