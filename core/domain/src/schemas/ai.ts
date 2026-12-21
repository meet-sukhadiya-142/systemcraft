import { z } from 'zod';
import {
  ClarificationId,
  FindingId,
  JobId,
  MessageId,
  NodeId,
  ProposalId,
  ReportId,
  RunId,
  ScenarioSetId,
  Sha256Hex,
  Slug,
  ThreadId,
  VersionId,
} from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { Label, RequirementText } from '../text.js';
import { DateOrTimestamp, HttpUrl, MicroUsd, Revision, Timestamp } from './common.js';
import {
  ComponentTypeId,
  EdgeSwapTarget,
  InputOrigin,
  MoveId,
  NodeSwapTarget,
  ScenarioSpec,
  VariantId,
} from './graph.js';
import {
  CapabilityId,
  ClassMapPreset,
  DomainId,
  FactIds,
  TaskId,
  TraitId,
  VariantScope,
} from './knowledge.js';
import { Regime } from './results.js';
import { Comparison, ScenarioOption } from './scenarios.js';

// CONTRACTS §3.7 AI artefacts. LLM output schemas contain no numeric metric, verdict, ranking or URL fields; IDs are
// strings restricted to the current call's issued set and validated in code.

const Id = z.string().min(1);
const CapabilityLevel = z.enum(['must', 'should']);
/** [start, end) offsets in UTF-16 code units of the NFC-normalised requirement text; end-exclusive, as String#slice. */
const TextSpan = z
  .tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])
  .refine(([start, end]) => start <= end, { message: 'A span ends at or after its start' });

/** Pattern inputs (PatternInput, §3.6) included. */
export const STATED_INPUT_NAMES = [
  'rps',
  'peakMultiplier',
  'peakDurationSec',
  'peaksPerMonth',
  'budgetUsd',
  'maxLatencyMs',
  'readShare',
  'payloadKB',
  'cacheHitRatio',
  'recordsPerFile',
  'rateLimitRps',
  'sendRatePerSec',
] as const;
export const StatedInputName = z.enum(STATED_INPUT_NAMES);
export type StatedInputName = z.infer<typeof StatedInputName>;

/** LLM output of `extract`. */
export const RequirementSpec = z.strictObject({
  domain: DomainId,
  /** ≤ 2,000 code points (§5.4, E_TEXT_LIMIT). */
  summary: RequirementText,
  capabilities: z.array(z.strictObject({ id: CapabilityId, level: CapabilityLevel })),
  stated: z.array(
    z.strictObject({
      name: StatedInputName,
      /** G0 resolves the typed source span. */
      inputId: Id,
      /** Required for per-sink inputs: whose provider limit it is. */
      subject: CapabilityId.optional(),
    }),
  ),
  unmapped: z.array(z.string()),
  assumptions: z.array(z.string()),
});
export type RequirementSpec = z.infer<typeof RequirementSpec>;

/** [GD-22] Stored per project as immutable revisions, separate from graph versions and the engine input hash. */
export const ConfirmedRequirement = z.strictObject({
  rev: Revision,
  spec: RequirementSpec,
  traits: z.array(TraitId),
  source: z.enum(['draft', 'user', 'sample']),
  confirmed: z.boolean(),
  createdAt: Timestamp,
});
export type ConfirmedRequirement = z.infer<typeof ConfirmedRequirement>;

/** [GD] G0: every parsed quantity ends bound to a field, explicitly rejected or explicitly queried. */
export const ParsedSpan = z.strictObject({
  inputId: Id,
  span: TextSpan,
  value: z.number(),
  unit: z.string(),
  /** 'p99 300ms' → 99; null when the text names no percentile (AIA-01). */
  percentile: z.number().int().min(1).max(99).nullable(),
  /** Fields the surrounding words allow, e.g. ['budgetUsd']. */
  candidateFields: z.array(z.string()),
  /** `by: 'user'` when a clarification answer bound it. */
  binding: z
    .union([
      z.strictObject({ field: Id, by: z.enum(['code', 'model', 'user']) }),
      z.strictObject({ rejected: z.string() }),
    ])
    .nullable(),
});
export type ParsedSpan = z.infer<typeof ParsedSpan>;

/** Every offered option is representable by the engine; there is no "leave latency unconstrained". */
export const ClarificationOption = z.discriminatedUnion('kind', [
  /**
   * Bind that span's value to the item's field, or to `field` when the span has several candidate fields
   * ([contract-change 1.1.0]: one option per candidate, so the user picks the field).
   */
  z.strictObject({
    kind: z.literal('use_span'),
    spanIndex: z.number().int().nonnegative(),
    field: Id.optional(),
    label: z.string(),
  }),
  z.strictObject({
    kind: z.literal('use_value'),
    value: z.number(),
    unit: z.string(),
    label: z.string(),
  }),
  /** The user types the value. */
  z.strictObject({
    kind: z.literal('typed'),
    unit: z.string(),
    min: z.number(),
    max: z.number(),
    label: z.string(),
  }),
  /** Reject a span (never offered for a required field). */
  z.strictObject({
    kind: z.literal('not_a_requirement'),
    spanIndex: z.number().int().nonnegative(),
    label: z.string(),
  }),
]);
export type ClarificationOption = z.infer<typeof ClarificationOption>;

export const Clarification = z.strictObject({
  clarificationId: ClarificationId,
  /** SHA-256 of the NFC-normalised requirement text. */
  textHash: Sha256Hex,
  items: z.array(
    z.strictObject({
      itemId: Id,
      field: Id,
      subject: CapabilityId.optional(),
      spans: z.array(TextSpan),
      kind: z.enum(['conflict', 'unbound_quantity', 'missing_required', 'unsupported_target']),
      /** e.g. 'P99 targets are not modelled (mean only, P99 at P1)' */
      message: z.string(),
      options: z.array(ClarificationOption),
    }),
  ),
});
export type Clarification = z.infer<typeof Clarification>;

/** Bound to one clarification and the exact text it was raised on; every item is answered exactly once (else 422). */
export const ClarificationAnswers = z.strictObject({
  clarificationId: ClarificationId,
  sourceJobId: JobId,
  textHash: Sha256Hex,
  items: z
    .array(
      z.strictObject({
        itemId: Id,
        optionIndex: z.number().int().nonnegative(),
        /** Only for 'typed'. */
        value: z.number().optional(),
      }),
    )
    .refine((items) => new Set(items.map((item) => item.itemId)).size === items.length, {
      message: 'Each item is answered exactly once',
    }),
});
export type ClarificationAnswers = z.infer<typeof ClarificationAnswers>;

/**
 * LLM output of `topology`. Shares, retries and provider limits come from the cited pattern's defaults and typed user
 * inputs, never from the model.
 */
export const TopologyProposal = z.strictObject({
  nodes: z.array(
    z.strictObject({
      id: NodeId,
      type: ComponentTypeId,
      variant: VariantId,
      label: Label,
      /** Enums only: writePolicy, consistency, deployment… */
      qualitative: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
      rationale: z.strictObject({ text: z.string(), patternIds: z.array(Id), factIds: FactIds }),
    }),
  ),
  edges: z.array(
    z.strictObject({
      source: NodeId,
      target: NodeId,
      mode: z.enum(['sync', 'async']),
      carries: z.enum(['auto', 'reads', 'writes', 'both']),
      purpose: z.string(),
      batchUnit: z.enum(['record', 'file']).optional(),
      classMap: ClassMapPreset.optional(),
      patternId: Id.optional(),
    }),
  ),
});
export type TopologyProposal = z.infer<typeof TopologyProposal>;

export const InputRef = z.strictObject({ kind: z.enum(['input', 'preset']), id: Id });
export type InputRef = z.infer<typeof InputRef>;
export const ArgRef = z.strictObject({
  kind: z.enum(['input', 'preset', 'entity', 'fact']),
  id: Id,
});
export type ArgRef = z.infer<typeof ArgRef>;

export const GET_CARDS_MAX = 3;
/** [GD] 1–3 IDs from the concept catalog; any other ID rejects the plan. */
export const GetCardsStep = z.strictObject({
  tool: z.literal('getCards'),
  cardIds: z
    .tuple([Id], Id)
    .refine((ids) => ids.length <= GET_CARDS_MAX, { message: `At most ${GET_CARDS_MAX} card IDs` })
    .meta({ maxItems: GET_CARDS_MAX }),
});
export type GetCardsStep = z.infer<typeof GetCardsStep>;

// A plain union: swapComponent has two shapes, so `tool` cannot discriminate.
export const AdvisorStep = z.union([
  z.strictObject({ tool: z.enum(['getArchitecture', 'findCheaper', 'suggestScenarios']) }),
  z.strictObject({
    tool: z.literal('runSurge'),
    multiplier: InputRef,
    mode: z.enum(['sustained', 'burst']),
  }),
  z.strictObject({ tool: z.literal('simulate'), presetId: Id }),
  z.strictObject({ tool: z.enum(['compareScaling', 'sizeNode']), nodeId: NodeId }),
  NodeSwapTarget.extend({ tool: z.literal('swapComponent') }),
  EdgeSwapTarget.extend({ tool: z.literal('swapComponent') }),
  z.strictObject({ tool: z.literal('explainMetric'), claimId: Id }),
  GetCardsStep,
]);
export type AdvisorStep = z.infer<typeof AdvisorStep>;

export const ADVISOR_PLAN_MAX_STEPS = 4;
/**
 * LLM output of `advisor_plan`. The intent-specific tool allow-list is validated in code. A concept question is exactly
 * one getCards step with 1–3 card IDs (A§10.6; A§11.1 errata 2026-12-21).
 */
export const AdvisorPlan = z.discriminatedUnion('intent', [
  z.strictObject({ intent: z.literal('out_of_scope'), steps: z.tuple([]) }),
  z.strictObject({ intent: z.literal('concept'), steps: z.tuple([GetCardsStep]) }),
  z.strictObject({
    intent: z.enum(['explain_metric', 'what_if', 'compare_options', 'recommend_fix']),
    steps: z.array(AdvisorStep).max(ADVISOR_PLAN_MAX_STEPS),
  }),
]);
export type AdvisorPlan = z.infer<typeof AdvisorPlan>;

export const Polarity = z.enum(['pro', 'con']);
export type Polarity = z.infer<typeof Polarity>;

/** LLM output of `advisor_answer`, `report`, `draft_explain` and `architect_explain`. */
export const ClaimSet = z.strictObject({
  claimIds: z.array(Id),
  prosCons: z.array(
    z.strictObject({
      optionId: Id,
      dimension: Id,
      polarity: Polarity,
      factIds: FactIds,
      text: z.string(),
    }),
  ),
  notes: z.array(
    z.strictObject({ kind: z.enum(['explain', 'consider']), text: z.string(), factIds: FactIds }),
  ),
});
export type ClaimSet = z.infer<typeof ClaimSet>;

/** module 13, AI Architect: an Architect move plan carries at most 5 moves. */
export const MOVE_PLAN_MAX_MOVES = 5;
/** LLM output of `architect_moves`. */
export const MovePlan = z.strictObject({
  moves: z
    .array(
      z.strictObject({
        moveId: MoveId,
        targetIds: z.array(Id),
        params: z.record(z.string(), ArgRef),
        addresses: z.string(),
        rationale: z.string(),
        factIds: FactIds,
      }),
    )
    .max(MOVE_PLAN_MAX_MOVES),
});
export type MovePlan = z.infer<typeof MovePlan>;

export const Severity = z.enum(['error', 'warn', 'info']);
export type Severity = z.infer<typeof Severity>;

/** LLM output of `review`. */
export const ReviewFindings = z.strictObject({
  findings: z.array(
    z.strictObject({
      item: Id,
      severity: Severity,
      nodeIds: z.array(NodeId),
      rationale: z.string(),
      factIds: FactIds,
      claimIds: z.array(Id),
      suggestedMoveId: MoveId.optional(),
      confidence: z.enum(['low', 'medium', 'high']),
    }),
  ),
});
export type ReviewFindings = z.infer<typeof ReviewFindings>;

/** Every schema a model call may return; CONTRACTS §10 check 9 runs over these. */
export const LLM_OUTPUT_SCHEMAS = {
  RequirementSpec,
  TopologyProposal,
  AdvisorPlan,
  ClaimSet,
  MovePlan,
  ReviewFindings,
} as const;
export type LlmOutputSchemaName = keyof typeof LLM_OUTPUT_SCHEMAS;

/** CONTRACTS §3.7 [GD] (module 13, AI Architect): the output schema per task; ai/pipelines re-exports this map. */
export const TASK_OUTPUT_SCHEMA: Readonly<Record<TaskId, LlmOutputSchemaName>> = {
  extract: 'RequirementSpec',
  topology: 'TopologyProposal',
  advisor_plan: 'AdvisorPlan',
  advisor_answer: 'ClaimSet',
  report: 'ClaimSet',
  architect_moves: 'MovePlan',
  architect_explain: 'ClaimSet',
  review: 'ReviewFindings',
  draft_explain: 'ClaimSet',
};

export const LlmOrigin = z.enum(['fixture', 'live', 'replay']);
export type LlmOrigin = z.infer<typeof LlmOrigin>;
export const LlmFailureStatus = z.enum(['refused', 'incomplete', 'invalid', 'blocked', 'error']);
export type LlmFailureStatus = z.infer<typeof LlmFailureStatus>;

const llmResultMeta = {
  origin: LlmOrigin,
  cached: z.boolean(),
  attempt: z.number().int().nonnegative(),
  usage: z
    .strictObject({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
    })
    .nullable(),
  costMicroUsd: MicroUsd.nullable(),
};

export type LLMResult<T> = {
  origin: LlmOrigin;
  cached: boolean;
  attempt: number;
  usage: { inputTokens: number; outputTokens: number } | null;
  costMicroUsd: number | null;
} & ({ status: 'ok'; value: T } | { status: LlmFailureStatus; code: string });

/** Schema of an LLMResult carrying `value`. */
export function LLMResult<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion('status', [
    z.strictObject({ ...llmResultMeta, status: z.literal('ok'), value }),
    z.strictObject({ ...llmResultMeta, status: LlmFailureStatus, code: Id }),
  ]);
}

/**
 * [GD-8] `ai/fixtures/<task>/<scenarioId>/<attempt>.json` (module 09, LLM client specification): a synthetic response for the fixture transport.
 * Never 'blocked': budget, context and rate blocks happen before any transport. An `ok` response parses with its task's
 * output schema; the other statuses carry what the transport would have received (invalid JSON, a cut-off answer…).
 */
export const LlmFixture = z
  .strictObject({
    match: z.strictObject({ task: TaskId, scenarioId: Slug, promptVersion: Id }),
    status: z.enum(['ok', 'refused', 'incomplete', 'invalid', 'error']),
    /** The task's output JSON, or raw text. */
    response: z.unknown(),
    usage: llmResultMeta.usage,
  })
  .superRefine((fixture, ctx) => {
    const name = TASK_OUTPUT_SCHEMA[fixture.match.task];
    if (fixture.status === 'ok' && !LLM_OUTPUT_SCHEMAS[name].safeParse(fixture.response).success) {
      ctx.addIssue({
        code: 'custom',
        message: `An ok fixture's response parses with ${name}`,
        path: ['response'],
      });
    }
  });
export type LlmFixture = z.infer<typeof LlmFixture>;

/** `text:<SHA-256 of the normalised text>`, `<kind>:<inputHash of the pinned version>` or `<kind>:default`. */
export const LLM_FIXTURE_INDEX_KEY =
  /^(?:text:[0-9a-f]{64}|(?:draft|advise|report|architect|review):(?:[0-9a-f]{64}|default))$/;

/**
 * [GD-8] `ai/fixtures/index.json` (module 09, LLM client specification): routing key → scenarioId. The server tags the job `fixture:<scenarioId>`
 * at submission; a job no key matches is tagged `fixture:unknown`.
 */
export const LlmFixtureIndex = z.record(z.string().regex(LLM_FIXTURE_INDEX_KEY), Slug);
export type LlmFixtureIndex = z.infer<typeof LlmFixtureIndex>;

const RunPointer = z.strictObject({ runId: RunId, pointer: JsonPointer });

/** Bound in code to exactly one operand form: a direct run value, or a stored comparison delta with BOTH runs. */
export const ClaimOperand = z.discriminatedUnion('kind', [
  RunPointer.extend({ kind: z.literal('run') }),
  z.strictObject({
    kind: z.literal('delta'),
    scenarioSetId: ScenarioSetId,
    deltaId: Id,
    from: RunPointer,
    to: RunPointer,
  }),
]);
export type ClaimOperand = z.infer<typeof ClaimOperand>;

/** Never sent with raw values to the model. */
export const IssuedClaim = z.strictObject({
  claimId: Id,
  subject: z.string(),
  metric: z.string(),
  optionId: Id.optional(),
  regime: Regime.optional(),
  unit: z.string(),
  comparator: z.enum(['higher', 'lower', 'equal', 'meets', 'violates']).optional(),
  operand: ClaimOperand,
  formula: z.string().optional(),
});
export type IssuedClaim = z.infer<typeof IssuedClaim>;

export const CLAIM_CATALOG_MAX = 40;
/** The planner receives only IDs and subjects, no values (≤ 40 entries). */
export const ClaimCatalogEntry = z.strictObject({
  claimId: Id,
  subject: z.string(),
  metric: z.string(),
  regime: Regime.optional(),
});
export type ClaimCatalogEntry = z.infer<typeof ClaimCatalogEntry>;

const priceSegmentShape = {
  kind: z.literal('price'),
  priceId: Id,
  display: z.string(),
  sourceUrl: HttpUrl,
  retrievedAt: DateOrTimestamp,
};

export const RenderedSegment = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: z.string() }),
  /** One link for a run value, two for a delta. */
  z.strictObject({
    kind: z.literal('metric'),
    claimId: Id,
    display: z.string(),
    links: z.array(RunPointer).min(1).max(2),
  }),
  z.discriminatedUnion('origin', [
    z.strictObject({ ...priceSegmentShape, origin: z.literal('organiser_chart'), chartId: Id }),
    z.strictObject({ ...priceSegmentShape, origin: z.literal('aws_reference'), sku: Id }),
  ]),
  z.strictObject({ kind: z.literal('citation'), factId: Id, cardId: Id, sourceUrl: HttpUrl }),
]);
export type RenderedSegment = z.infer<typeof RenderedSegment>;

export const RenderedAnswer = z.strictObject({
  segments: z.array(RenderedSegment),
  withheldClaims: z.number().int().nonnegative(),
  origin: LlmOrigin,
});
export type RenderedAnswer = z.infer<typeof RenderedAnswer>;

export const DecisionReport = z.strictObject({
  reportId: ReportId,
  scenarioSetId: ScenarioSetId,
  question: z.string(),
  options: z.array(ScenarioOption),
  comparison: Comparison,
  prosCons: z.array(
    z.strictObject({ optionId: Id, dimension: Id, polarity: Polarity, rendered: RenderedAnswer }),
  ),
  narrative: RenderedAnswer,
  missingDimensions: z.array(z.strictObject({ optionId: Id, dimension: Id })),
  status: z.enum(['complete', 'degraded']),
  versions: z.record(z.string(), z.string()),
});
export type DecisionReport = z.infer<typeof DecisionReport>;

export const AdvisorMessage = z
  .strictObject({
    messageId: MessageId,
    threadId: ThreadId,
    versionId: VersionId,
    role: z.enum(['user', 'assistant']),
    question: z.string().optional(),
    plan: AdvisorPlan.optional(),
    toolResults: z.array(z.strictObject({ tool: Id, ref: z.string() })).optional(),
    answer: RenderedAnswer.optional(),
    suggestedScenarios: z.array(ScenarioSpec).optional(),
    /** A§12.5: an answer pins its knowledge, prompt, schema and route versions; a user message has none. */
    versions: z.record(z.string(), z.string()).optional(),
    createdAt: Timestamp,
  })
  .refine((message) => (message.role === 'assistant') === (message.versions !== undefined), {
    message: 'An assistant message pins its versions; a user message has none',
    path: ['versions'],
  });
export type AdvisorMessage = z.infer<typeof AdvisorMessage>;

/** [GD, errata 2026-12-19] What checklist() (G5), the preview worker and R1 produce; no storage identity. */
export const ComputedFinding = z.strictObject({
  source: z.enum(['checklist', 'reviewer']),
  item: Id,
  severity: Severity,
  nodeIds: z.array(NodeId),
  message: z.union([RenderedAnswer, z.string()]),
  fixMoveId: MoveId.optional(),
});
export type ComputedFinding = z.infer<typeof ComputedFinding>;

export const FindingTarget = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('version'), versionId: VersionId }),
  /** A proposal's finding can be fixed only once appliedVersionId is set. */
  z.strictObject({
    kind: z.literal('proposal'),
    proposalId: ProposalId,
    appliedVersionId: VersionId.nullable(),
  }),
]);
export type FindingTarget = z.infer<typeof FindingTarget>;

/** A persisted finding (findings table, GET /api/findings). */
export const Finding = ComputedFinding.extend({
  findingId: FindingId,
  status: z.enum(['open', 'dismissed', 'fixed']),
  target: FindingTarget,
});
export type Finding = z.infer<typeof Finding>;

/** [GD] Engine break-even inputs for COST-04/COST-06, computed by the server after a save. */
export const Counterfactual = z.strictObject({
  ruleId: z.enum(['COST-04', 'COST-06']),
  nodeId: NodeId,
  change: z.enum(['swap_to_lambda', 'dynamo_capacity_mode']),
  currentMicroUsd: MicroUsd,
  alternativeMicroUsd: MicroUsd.nullable(),
  alternativeRunId: RunId,
});
export type Counterfactual = z.infer<typeof Counterfactual>;

export const G0Report = z
  .strictObject({
    /** Every parsed quantity, bound, rejected or queried. */
    spans: z.array(ParsedSpan),
    resolved: z.array(
      z.strictObject({
        name: StatedInputName,
        value: z.number(),
        unit: z.string(),
        /** null for a typed answer, which has no source text. */
        span: TextSpan.nullable(),
        /** 'user' when a clarification answer fixed it; a default never overwrites it. */
        origin: InputOrigin.extract(['draft', 'user']),
        /** [contract-change 1.1.0] The capability a per-sink input belongs to (e.g. whose `rateLimitRps`). */
        subject: CapabilityId.optional(),
      }),
    ),
    /**
     * [contract-change 1.1.0] Step 6: domain-profile defaults (workload and constraints), applied last and only to
     * fields that are still unset, each shown as "Assumed". A field in `resolved` is never repeated here.
     */
    assumed: z
      .array(
        z.strictObject({
          name: StatedInputName,
          value: z.number(),
          unit: z.string(),
          origin: z.literal('profile_default'),
        }),
      )
      .default([]),
    missing: z.array(z.string()),
    conflicts: z.array(z.strictObject({ name: z.string(), spans: z.array(TextSpan) })),
    status: z.enum(['pass', 'needs_confirmation']),
    clarification: Clarification.nullable(),
  })
  .refine(
    (report) => {
      const asks = (report.clarification?.items.length ?? 0) > 0;
      return (report.status === 'needs_confirmation') === asks;
    },
    {
      message: "status is 'needs_confirmation' exactly when the clarification has items",
      path: ['status'],
    },
  );
export type G0Report = z.infer<typeof G0Report>;

export const CoverageReport = z
  .strictObject({
    capabilities: z.array(
      z.strictObject({
        id: CapabilityId,
        level: CapabilityLevel,
        status: z.enum(['covered', 'gap']),
        evidence: z.array(z.string()),
      }),
    ),
    /** 'not_assessed' with zero musts, never 100%. */
    mustCoverage: z.union([z.number(), z.literal('not_assessed')]),
    status: z.enum(['pass', 'gaps', 'not_assessed']),
  })
  .refine(
    (report) =>
      (report.mustCoverage === 'not_assessed') ===
      !report.capabilities.some((capability) => capability.level === 'must'),
    {
      message: "mustCoverage is 'not_assessed' exactly when there are no must capabilities",
      path: ['mustCoverage'],
    },
  );
export type CoverageReport = z.infer<typeof CoverageReport>;

/** [GD] Binds a cited fact to the option, dimension and conditions it is cited for (G7). */
export const FactBinding = z.strictObject({
  factId: Id,
  /** null = applies to the whole question (notes). */
  optionId: Id.nullable(),
  dimension: Id,
  variants: VariantScope,
  conditions: z.array(z.string()),
});
export type FactBinding = z.infer<typeof FactBinding>;

export const GroundingContext = z.strictObject({
  issuedClaims: z.array(IssuedClaim),
  bindings: z.array(FactBinding),
  requiredDimensions: z.array(z.strictObject({ optionId: Id, dimension: Id })),
  allowList: z.array(z.string()),
});
export type GroundingContext = z.infer<typeof GroundingContext>;

export const GroundingReport = z.strictObject({
  accepted: ClaimSet,
  withheld: z.array(z.strictObject({ path: z.string(), code: Id })),
  g8: z.array(z.strictObject({ optionId: Id, pro: z.boolean(), con: z.boolean() })),
  status: z.enum(['pass', 'repairable', 'degraded']),
});
export type GroundingReport = z.infer<typeof GroundingReport>;
