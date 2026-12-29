import { z } from 'zod';
import { basisIdSchema, idSchema } from '../ids.js';
import { requirementTextSchema } from '../text.js';
import {
  advisorMessageSchema,
  clarificationAnswersSchema,
  clarificationSchema,
  confirmedRequirementSchema,
  coverageReportSchema,
  findingSchema,
  requirementSpecSchema,
  traitIdSchema,
} from './ai.js';
import {
  architectureDocSchema,
  constraintsSchema,
  inputOriginsSchema,
  moveIdSchema,
  workloadSchema,
} from './graph.js';
import { aiEffortSchema } from './llm.js';
import { versionOriginSchema } from './routes.js';
import {
  basisRequestSchema,
  candidateEventSchema,
  searchResultSchema,
  spaceRequestSchema,
} from './scenarios.js';

// CONTRACTS §3.8, §5.8–§5.10, §5.13 and §6: jobs, their events, traces, the budget ledger and replay
// recordings (module 08).

export const JOB_KINDS = [
  'draft',
  'advise',
  'report',
  'architect',
  'review',
  'alternatives',
] as const;
export const jobKindSchema = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof jobKindSchema>;

export const JOB_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'degraded',
  'failed',
  'blocked',
  'cancelled',
] as const;
export const jobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const TERMINAL_JOB_STATUSES = [
  'succeeded',
  'degraded',
  'failed',
  'blocked',
  'cancelled',
] as const satisfies readonly JobStatus[];
export const terminalJobStatusSchema = z.enum(TERMINAL_JOB_STATUSES);
export type TerminalJobStatus = z.infer<typeof terminalJobStatusSchema>;

/** Replays a recorded, verified live run; never falls back to a live call (§5.13). */
export const replayRefSchema = z.strictObject({ recordingId: idSchema('rec') });

const replay = { replay: replayRefSchema.optional() };

// Characters that draw nothing (zero-width spaces and joiners): text of only these and whitespace is blank.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;
const space = { space: spaceRequestSchema.optional() };

/** §3.8 `JobInput`. Texts are ≤ 2,000 code points (`E_TEXT_LIMIT`). */
export const jobInputSchema = z
  .union([
    z.strictObject({
      kind: z.literal('draft'),
      requirement: requirementTextSchema,
      answers: clarificationAnswersSchema.optional(),
      effort: aiEffortSchema.optional(),
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('advise'),
      threadId: idSchema('thr').optional(),
      question: requirementTextSchema,
      basis: basisRequestSchema.optional(),
      effort: aiEffortSchema.optional(),
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('report'),
      scenarioSetId: idSchema('scn'),
      question: requirementTextSchema.optional(),
      effort: aiEffortSchema.optional(),
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('architect'),
      mode: z.literal('improve'),
      basis: basisRequestSchema,
      pinnedMove: z
        .strictObject({ moveId: moveIdSchema, targetIds: z.array(z.string().max(40)).max(20) })
        .optional(),
      effort: aiEffortSchema.optional(),
      ...space,
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('architect'),
      mode: z.literal('from_proposal'),
      proposalId: idSchema('prp'),
      effort: aiEffortSchema.optional(),
      ...space,
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('architect'),
      mode: z.literal('from_numbers'),
      workload: workloadSchema,
      constraints: constraintsSchema,
      effort: aiEffortSchema.optional(),
      ...space,
    }),
    z.strictObject({
      kind: z.literal('architect'),
      mode: z.literal('continue'),
      resumeOf: idSchema('job'),
    }),
    z.strictObject({
      kind: z.literal('review'),
      proposalId: idSchema('prp').optional(),
      effort: aiEffortSchema.optional(),
      ...replay,
    }),
    z.strictObject({
      kind: z.literal('alternatives'),
      basis: basisRequestSchema.optional(),
      proposalId: idSchema('prp').optional(),
    }),
  ])
  // The OpenAPI component is `JobRequestInput`: the provider names the request variant of `Job` "JobInput".
  .meta({ id: 'JobRequestInput' });
export type JobInput = z.infer<typeof jobInputSchema>;

export const createJobRequestSchema = z
  .strictObject({
    kind: jobKindSchema,
    projectId: idSchema('prj'),
    versionId: idSchema('ver').optional(),
    /** Unique per (project, kind); a resubmission with the same input returns the same job. */
    idempotencyKey: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_.:-]+$/),
    /** The editor's revision after flushing autosave (finding 16). */
    clientRev: z.number().int().min(0).optional(),
    input: jobInputSchema,
  })
  .superRefine((body, ctx) => {
    if (body.input.kind !== body.kind) {
      ctx.addIssue({ code: 'custom', path: ['input', 'kind'], message: 'Must equal kind' });
    }
    // A new job needs something to ask (AI-01): blank text would reach the model step and use quota.
    // Only the request is checked, so stored jobs and empty requirement documents stay valid.
    const text =
      body.input.kind === 'draft'
        ? { field: 'requirement', value: body.input.requirement }
        : body.input.kind === 'advise' || body.input.kind === 'report'
          ? { field: 'question', value: body.input.question }
          : null;
    if (text?.value !== undefined && text.value.replace(INVISIBLE, '').trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['input', text.field],
        message: text.field === 'requirement' ? 'Describe the system to draft' : 'Enter a question',
      });
    }
  })
  .meta({ id: 'CreateJobRequest' });
export type CreateJobRequest = z.input<typeof createJobRequestSchema>;

export const createJobResponseSchema = z
  .strictObject({ jobId: idSchema('job'), status: jobStatusSchema, eventsUrl: z.string() })
  .meta({ id: 'CreateJobResponse' });
export type CreateJobResponse = z.infer<typeof createJobResponseSchema>;

// ── Proposals and the job record ───────────────────────────────────────────────────────────────

export const aiVersionOriginSchema = z.enum([
  'ai_draft',
  'reference_template',
  'ai_architect',
  'reviewer_fix',
]);
export type AiVersionOrigin = z.infer<typeof aiVersionOriginSchema>;

export const readyToApplySchema = z
  .strictObject({
    proposalId: idSchema('prp'),
    proposedVersionDoc: architectureDocSchema,
    diffSummary: z.string(),
    versionOrigin: aiVersionOriginSchema,
    inputOrigins: inputOriginsSchema,
    baseVersionId: idSchema('ver').nullable(),
    baselineRunId: idSchema('run').nullable(),
    destinationHeadVersionId: idSchema('ver'),
    basisId: basisIdSchema.nullable(),
    proposedRequirement: z
      .strictObject({ spec: requirementSpecSchema, traits: z.array(traitIdSchema) })
      .optional(),
  })
  .meta({ id: 'ReadyToApply' });
export type ReadyToApply = z.infer<typeof readyToApplySchema>;

export const proposalCheckSchema = z.strictObject({
  gate: z.string(),
  status: z.enum(['pass', 'warn']),
});

export const proposalSchema = z
  .strictObject({
    proposalId: idSchema('prp'),
    jobId: idSchema('job'),
    state: z.enum(['checked', 'applied', 'superseded']),
    readyToApply: readyToApplySchema,
    checks: z.array(proposalCheckSchema),
    appliedVersionId: idSchema('ver').nullable(),
  })
  .meta({ id: 'Proposal' });
export type Proposal = z.infer<typeof proposalSchema>;

export const jobResultSchema = z.strictObject({
  type: z.enum(['version', 'advisor_message', 'report', 'findings', 'search', 'clarification']),
  id: z.string(),
  clarification: clarificationSchema.optional(),
});
export type JobResult = z.infer<typeof jobResultSchema>;

export const jobErrorSchema = z.strictObject({ code: z.string(), message: z.string() });

export const jobOriginSchema = z.enum(['none', 'fixture', 'live', 'replay', 'mixed']);
export type JobOrigin = z.infer<typeof jobOriginSchema>;

export const jobSchema = z
  .strictObject({
    jobId: idSchema('job'),
    projectId: idSchema('prj'),
    versionId: idSchema('ver').nullable(),
    kind: jobKindSchema,
    status: jobStatusSchema,
    /** The effort the job was admitted with; null for kinds that make no model call. */
    effort: aiEffortSchema.nullable(),
    stage: z.string().nullable(),
    progress: z.strictObject({ done: z.number(), total: z.number().nullable() }).nullable(),
    origin: jobOriginSchema,
    /** Sum of this job's ledger rows; null when any of them is still unknown. */
    llmCostMicroUsd: z.number().int().nullable(),
    proposal: proposalSchema.nullable(),
    result: jobResultSchema.nullable(),
    basisId: basisIdSchema.nullable(),
    requirementRev: z.number().int().nullable(),
    basis: basisRequestSchema.nullable(),
    baselineRunId: idSchema('run').nullable(),
    destinationHeadVersionId: idSchema('ver').nullable(),
    /** `advise` only: the thread the answer is written to, which submission makes for a first question. */
    threadId: idSchema('thr').optional(),
    attempt: z.number().int().min(0),
    cancelRequested: z.boolean(),
    tags: z.array(z.string()),
    search: searchResultSchema.optional(),
    error: jobErrorSchema.nullable(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    finishedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Job' });
export type Job = z.infer<typeof jobSchema>;

export const cancelJobResponseSchema = z
  .union([
    z.strictObject({ status: z.literal('cancelled') }),
    z.strictObject({ status: z.literal('running'), cancelRequested: z.literal(true) }),
  ])
  .meta({ id: 'CancelJobResponse' });
export type CancelJobResponse = z.infer<typeof cancelJobResponseSchema>;

export const applyJobRequestSchema = z
  .strictObject({
    expectedHeadVersionId: idSchema('ver'),
    requirementRev: z.number().int().nullable(),
    clientRev: z.number().int().min(0).optional(),
    basis: basisRequestSchema.optional(),
    dirty: z.boolean(),
    confirmChangedHead: z.boolean().default(false),
  })
  .meta({ id: 'ApplyJobRequest' });
export type ApplyJobRequest = z.input<typeof applyJobRequestSchema>;

export const applyJobResponseSchema = z
  .strictObject({
    versionId: idSchema('ver'),
    headVersionId: idSchema('ver'),
    origin: versionOriginSchema,
    requirementRev: z.number().int().nullable(),
    clientRev: z.number().int().optional(),
  })
  .meta({ id: 'ApplyJobResponse' });
export type ApplyJobResponse = z.infer<typeof applyJobResponseSchema>;

// ── Events (§6): validated before they are stored, so raw model text is never streamed ────────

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

export const llmOriginSchema = z.enum(['fixture', 'live', 'replay']);
export type LlmOrigin = z.infer<typeof llmOriginSchema>;

/** The `data` payload of each event type. */
export const jobEventData = {
  stage: z.strictObject({
    stage: z.string().max(60),
    label: z.string().max(120),
    index: z.number().int().min(0),
    total: z.number().int().min(0),
  }),
  progress: z.strictObject({
    done: z.number().min(0),
    total: z.number().min(0).nullable(),
    unit: z.string().max(30),
  }),
  llm_call: z.strictObject({
    spanId: idSchema('spn'),
    task: z.string().max(40),
    model: z.string().max(120),
    origin: llmOriginSchema,
    attempt: z.number().int().min(1),
    status: z.enum(['ok', 'refused', 'incomplete', 'invalid', 'blocked', 'error']),
    tokensIn: z.number().int().nullable(),
    tokensOut: z.number().int().nullable(),
    costMicroUsd: z.number().int().nullable(),
    cached: z.boolean(),
    latencyMs: z.number().min(0),
  }),
  engine_run: z.strictObject({
    runId: idSchema('run'),
    inputHash: z.string(),
    resultHash: z.string(),
    verdict: z.enum(['FEASIBLE', 'INFEASIBLE', 'UNAVAILABLE']),
    totalMicroUsd: z.number().int().nullable(),
  }),
  gate: z.strictObject({
    gate: z.enum(GATES),
    status: z.enum(['pass', 'fail', 'warn', 'repaired', 'degraded']),
    details: z.array(z.strictObject({ code: z.string(), message: z.string().max(500) })).max(50),
  }),
  candidate: candidateEventSchema,
  partial_result: z.strictObject({
    kind: z.enum(['proposal', 'claims', 'search_progress', 'findings']),
    ref: z.string().max(100),
  }),
  result: z.strictObject({ result: jobResultSchema, search: searchResultSchema.optional() }),
  error: z.strictObject({
    code: z.string(),
    message: z.string().max(500),
    retryable: z.boolean(),
  }),
  done: z.strictObject({ status: terminalJobStatusSchema }),
} as const;

export type JobEventType = keyof typeof jobEventData;
export const JOB_EVENT_TYPES: readonly string[] = Object.keys(jobEventData);

const eventOf = <T extends JobEventType>(type: T) =>
  z.strictObject({
    type: z.literal(type),
    seq: z.number().int().min(1),
    data: jobEventData[type],
  });

export const jobEventSchema = z
  .discriminatedUnion('type', [
    eventOf('stage'),
    eventOf('progress'),
    eventOf('llm_call'),
    eventOf('engine_run'),
    eventOf('gate'),
    eventOf('candidate'),
    eventOf('partial_result'),
    eventOf('result'),
    eventOf('error'),
    eventOf('done'),
  ])
  .meta({ id: 'JobEvent' });
export type JobEvent = z.infer<typeof jobEventSchema>;

/** What a pipeline may yield; the runner assigns `seq` (finding N3). */
export type PipelineEvent = {
  [T in 'stage' | 'progress' | 'gate' | 'partial_result' | 'error']: {
    type: T;
    data: z.infer<(typeof jobEventData)[T]>;
  };
}['stage' | 'progress' | 'gate' | 'partial_result' | 'error'];

// ── Traces and prompts (§5.10) ─────────────────────────────────────────────────────────────────

export const spanKindSchema = z.enum([
  'http',
  'engine',
  'scenario',
  'gate',
  'retrieval',
  'llm',
  'candidate',
  'render',
  'job',
]);
export type SpanKind = z.infer<typeof spanKindSchema>;

export const spanAttrsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
export type SpanAttrs = z.infer<typeof spanAttrsSchema>;

export const traceSpanSchema = z
  .strictObject({
    spanId: idSchema('spn'),
    traceId: idSchema('trc'),
    parentId: z.string().nullable(),
    jobId: z.string().nullable(),
    attempt: z.number().int().nullable(),
    kind: spanKindSchema,
    name: z.string(),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime().nullable(),
    /** `abandoned`: left open by an attempt that no longer owns its job, or by a finished job. */
    status: z.enum(['open', 'ok', 'error', 'abandoned']),
    attrs: spanAttrsSchema,
    llm: z
      .strictObject({
        origin: llmOriginSchema,
        model: z.string(),
        promptVersion: z.string(),
        promptHash: z.string(),
        promptRef: z.string().nullable(),
        ledgerId: z.string().nullable(),
        tokensIn: z.number().int().nullable(),
        tokensOut: z.number().int().nullable(),
        costMicroUsd: z.number().int().nullable(),
        cacheHit: z.boolean(),
        attempt: z.number().int(),
        servedModel: z.string().nullable(),
        servedDeploymentId: z.string().nullable(),
        attemptedRetries: z.number().int().nullable(),
        attemptedFallbacks: z.number().int().nullable(),
        costSource: z.enum(['proxy', 'usage_rates']).nullable(),
      })
      .optional(),
  })
  .meta({ id: 'TraceSpan' });
export type TraceSpan = z.infer<typeof traceSpanSchema>;

export const traceResponseSchema = z
  .strictObject({
    traceId: idSchema('trc'),
    jobId: z.string().nullable(),
    spans: z.array(traceSpanSchema),
    gaps: z.array(
      z.strictObject({ kind: z.literal('preview_spans_not_recorded'), count: z.number().int() }),
    ),
  })
  .meta({ id: 'TraceResponse' });
export type TraceResponse = z.infer<typeof traceResponseSchema>;

export const promptRecordResponseSchema = z
  .strictObject({
    promptVersion: z.string(),
    promptHash: z.string(),
    redactedMessages: z.array(
      z.strictObject({ role: z.enum(['system', 'user', 'assistant']), text: z.string() }),
    ),
    retrievalManifest: z.unknown().nullable(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'PromptRecordResponse' });
export type PromptRecordResponse = z.infer<typeof promptRecordResponseSchema>;

export const projectTraceRunSchema = z.strictObject({
  traceId: idSchema('trc'),
  jobId: idSchema('job'),
  kind: jobKindSchema,
  status: jobStatusSchema,
  startedAt: z.iso.datetime().nullable(),
  durationMs: z.number().nullable(),
  llmCalls: z.number().int(),
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  /** Summed from the job's ledger rows; null when any is unknown. */
  llmCostMicroUsd: z.number().int().nullable(),
  engineRuns: z.number().int(),
  /** The effort the run's job was admitted with; null for kinds that make no model call. */
  effort: aiEffortSchema.nullable(),
  origin: jobOriginSchema,
});
export type ProjectTraceRun = z.infer<typeof projectTraceRunSchema>;

export const projectTracesResponseSchema = z
  .strictObject({ runs: z.array(projectTraceRunSchema) })
  .meta({ id: 'ProjectTracesResponse' });
export type ProjectTracesResponse = z.infer<typeof projectTracesResponseSchema>;

// ── Budget (§3.8 `BudgetSummary`) ──────────────────────────────────────────────────────────────

export const BUDGET_LIMIT_MICRO_USD = 10_000_000;
export const DEMO_RESERVE_MICRO_USD = 1_500_000;
export const BUDGET_THRESHOLDS = { warn: 0.6, nonDemoBlock: 0.85 } as const;

export const budgetSummarySchema = z
  .strictObject({
    limitMicroUsd: z.literal(BUDGET_LIMIT_MICRO_USD),
    spentMicroUsd: z.number().int(),
    reservedMicroUsd: z.number().int(),
    unknownUsageCalls: z.number().int(),
    demoReserveMicroUsd: z.literal(DEMO_RESERVE_MICRO_USD),
    thresholds: z.strictObject({ warn: z.literal(0.6), nonDemoBlock: z.literal(0.85) }),
    state: z.enum(['ok', 'warn', 'demo_only', 'blocked', 'unreconciled']),
    openingMicroUsd: z.number().int().nullable(),
    ratesConfirmed: z.boolean(),
    boundExceeded: z.boolean(),
    gatewayKeySpendMicroUsd: z.number().int().nullable(),
    byModel: z.array(
      z.strictObject({
        model: z.string(),
        calls: z.number().int(),
        costMicroUsd: z.number().int(),
      }),
    ),
    byKind: z.array(
      z.strictObject({
        kind: z.union([jobKindSchema, z.literal('probe')]),
        calls: z.number().int(),
        costMicroUsd: z.number().int(),
      }),
    ),
    /** IAM-08: the active workspace's share of the global ledger and its soft quota. */
    workspace: z.strictObject({
      workspaceId: idSchema('wsp'),
      spentMicroUsd: z.number().int(),
      reservedMicroUsd: z.number().int(),
      quotaMicroUsd: z.number().int().nullable(),
    }),
  })
  .meta({ id: 'BudgetSummary' });
export type BudgetSummary = z.infer<typeof budgetSummarySchema>;

// ── Replay recordings (§3.8, §5.13) ────────────────────────────────────────────────────────────

export const recordingReleaseSchema = z.strictObject({
  imageId: z.string(),
  bundleDigests: z.record(z.string(), z.string()),
  promptVersion: z.string(),
});

export const recordingSummarySchema = z
  .strictObject({
    recordingId: idSchema('rec'),
    kind: jobKindSchema,
    label: z.string(),
    release: recordingReleaseSchema,
    visibility: z.enum(['team', 'judge']),
    publishedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'RecordingSummary' });
export type RecordingSummary = z.infer<typeof recordingSummarySchema>;

export const listRecordingsResponseSchema = z
  .strictObject({ recordings: z.array(recordingSummarySchema) })
  .meta({ id: 'ListRecordingsResponse' });
export type ListRecordingsResponse = z.infer<typeof listRecordingsResponseSchema>;

export const createRecordingRequestSchema = z
  .strictObject({
    jobId: idSchema('job'),
    label: z.string().trim().min(1).max(60),
  })
  .meta({ id: 'CreateRecordingRequest' });

export const recordingSchema = recordingSummarySchema
  .extend({
    projectId: idSchema('prj'),
    sourceJobId: idSchema('job'),
    inputDigest: z.string(),
    events: z.array(jobEventSchema),
    result: jobResultSchema.nullable(),
    traceId: idSchema('trc'),
  })
  .meta({ id: 'ReplayRecording' });
export type ReplayRecording = z.infer<typeof recordingSchema>;

// ── Requirement and read-model routes (§5.4, §5.9) ─────────────────────────────────────────────

export const putRequirementRequestSchema = z
  .strictObject({
    /** The revision the editor edited; the current pointer must equal it (`409 E_STALE_REQUIREMENT`). */
    expectedRev: z.number().int().nullable(),
    spec: requirementSpecSchema,
    traits: z.array(traitIdSchema).max(100),
    confirmed: z.boolean(),
  })
  .meta({ id: 'PutRequirementRequest' });
export type PutRequirementRequest = z.infer<typeof putRequirementRequestSchema>;

export const putRequirementResponseSchema = z
  .strictObject({
    requirement: confirmedRequirementSchema,
    coverage: coverageReportSchema.nullable(),
    findings: z.array(findingSchema),
  })
  .meta({ id: 'PutRequirementResponse' });
export type PutRequirementResponse = z.infer<typeof putRequirementResponseSchema>;

export const advisorThreadResponseSchema = z
  .strictObject({
    threadId: idSchema('thr'),
    projectId: idSchema('prj'),
    messages: z.array(advisorMessageSchema),
  })
  .meta({ id: 'AdvisorThreadResponse' });
export type AdvisorThreadResponse = z.infer<typeof advisorThreadResponseSchema>;

// ── Findings of a design and the state of its review (§5.9; here because they carry a job status) ──

export const findingsResponseSchema = z
  .strictObject({
    findings: z.array(findingSchema),
    /** The newest review of this design in any state: without one, no reviewer finding means "not reviewed". */
    review: z.strictObject({ jobId: idSchema('job'), status: jobStatusSchema }).nullable(),
    /** With `earlier`: the older version the reviewer findings are about, when this one has no finished review. */
    earlierVersionId: idSchema('ver').optional(),
  })
  .meta({ id: 'FindingsResponse' });
export type FindingsResponse = z.infer<typeof findingsResponseSchema>;

/** Setting a reviewer finding aside, marking it done (`fixed`), or taking that back. It never changes a verdict. */
export const patchFindingRequestSchema = z
  .strictObject({ status: z.enum(['open', 'dismissed', 'fixed']) })
  .meta({ id: 'PatchFindingRequest' });
export type PatchFindingRequest = z.infer<typeof patchFindingRequestSchema>;
