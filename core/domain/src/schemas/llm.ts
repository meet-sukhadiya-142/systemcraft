import { z } from 'zod';
import { requirementSpecSchema } from './ai.js';
import { componentTypeIdSchema, moveIdSchema, variantIdSchema } from './graph.js';

// CONTRACTS §3.7 LLM output schemas (authored for modules 11 and 13, checked by contract check 9) and the module 09
// artefacts every AI module shares: task IDs, the rates and bound card (§3.8 RatesCard) and the fixture file (GD-8).
// Output schemas carry no numeric metric, verdict, ranking or URL field; IDs are strings that code validates against the
// call's issued set.

export const TASK_IDS = [
  'extract',
  'topology',
  'advisor_plan',
  'advisor_answer',
  'report',
  'architect_moves',
  'architect_explain',
  'review',
  'draft_explain',
] as const;
export const taskIdSchema = z.enum(TASK_IDS);
export type TaskId = z.infer<typeof taskIdSchema>;

// ── AI effort levels ───────────────────────────────────────────────────────────────────────────
// Users choose an effort level, never a model: code maps (provider preset × effort × task profile) to a
// route. `medium` is the default and behaves exactly as the single route set did before effort existed.

export const AI_EFFORTS = ['low', 'medium', 'high', 'advanced'] as const;
export const aiEffortSchema = z.enum(AI_EFFORTS);
export type AiEffort = z.infer<typeof aiEffortSchema>;
export const DEFAULT_AI_EFFORT: AiEffort = 'medium';

export const effortRank = (effort: AiEffort): number => AI_EFFORTS.indexOf(effort);

/** The lower of `effort` and `max`: how an administrator's ceiling caps a request. */
export const clampEffort = (effort: AiEffort, max: AiEffort): AiEffort =>
  effortRank(effort) <= effortRank(max) ? effort : max;

// ── Model routes (ARCHITECTURE §2.2): the canonical schema ai/llm and `ai.routes` both use ───────

export const LLM_PROFILES = ['fast', 'design', 'explain', 'critic'] as const;
export type LlmProfile = (typeof LLM_PROFILES)[number];
export const llmProfileSchema = z.enum(LLM_PROFILES);

export const LLM_OUTPUT_MODES = ['json_schema', 'json_object', 'text'] as const;

const modelNameSchema = z.string().min(1).max(200).nullable();

/** One profile's route at one effort: a primary model and an optional fallback and request shaping. */
export const llmRouteSchema = z
  .strictObject({
    primary: modelNameSchema,
    fallback: modelNameSchema,
    reasoningEffort: z.enum(['low', 'medium', 'high']).optional(),
    output: z.enum(LLM_OUTPUT_MODES).optional(),
    /** Multiplies the task's output cap (1–4): longer answers, or room for a model that thinks inside the cap. */
    outputCapFactor: z.number().min(1).max(4).optional(),
  })
  .meta({ id: 'LlmRoute' });
export type LlmRoute = z.infer<typeof llmRouteSchema>;

const profileRoutesSchema = z.partialRecord(llmProfileSchema, llmRouteSchema);

/**
 * `LLM_MODEL_ROUTES` and the `ai.routes` setting: the four profile keys override the MEDIUM effort (the
 * pre-effort shape, still accepted); an effort key overrides that effort's routes per profile. When both a
 * flat profile key and `medium` name a profile, `medium` wins.
 */
export const effortRoutesOverrideSchema = z
  .strictObject({
    fast: llmRouteSchema.optional(),
    design: llmRouteSchema.optional(),
    explain: llmRouteSchema.optional(),
    critic: llmRouteSchema.optional(),
    low: profileRoutesSchema.optional(),
    medium: profileRoutesSchema.optional(),
    high: profileRoutesSchema.optional(),
    advanced: profileRoutesSchema.optional(),
  })
  .meta({ id: 'EffortRoutesOverride' });
export type EffortRoutesOverride = z.infer<typeof effortRoutesOverrideSchema>;

/** B.5 'w→r', 'w→rw'; B.6 'r→w,w→w' (errata 2026-12-18). */
export const classMapPresetSchema = z.enum(['w_to_r', 'w_to_rw', 'rw_to_w']);
export type ClassMapPreset = z.infer<typeof classMapPresetSchema>;

const id = z.string().min(1).max(64);
const prose = (max: number) => z.string().min(1).max(max);
export const factIdsSchema = z.tuple([id], id);

// ── topology (design profile) ──────────────────────────────────────────────────────────────────

/**
 * What a connection is for, when it is not the way all the work goes: a record of each request or an outside service
 * that each request asks, only some of the changes, or only work that failed. Never a figure: code turns it into a share (AIA-10).
 */
export const trafficUseSchema = z.enum(['every_request', 'some', 'on_failure']);
export type TrafficUse = z.infer<typeof trafficUseSchema>;

/** What a worker puts in object storage: small records collected into files, or items that are files themselves. */
export const storedAsSchema = z.enum(['many_per_file', 'one_per_file']);
export type StoredAs = z.infer<typeof storedAsSchema>;

export const topologyProposalSchema = z
  .strictObject({
    nodes: z
      .array(
        z.strictObject({
          id,
          type: componentTypeIdSchema,
          variant: variantIdSchema,
          label: prose(60),
          /** Enums only: writePolicy, consistency, deployment, capacity mode… never a number. */
          qualitative: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
          rationale: z.strictObject({
            text: prose(600),
            patternIds: z.array(id),
            factIds: factIdsSchema,
          }),
        }),
      )
      .max(40),
    edges: z
      .array(
        z.strictObject({
          source: id,
          target: id,
          mode: z.enum(['sync', 'async']),
          carries: z.enum(['auto', 'reads', 'writes', 'both']),
          purpose: prose(200),
          batchUnit: z.enum(['record', 'file']).optional(),
          classMap: classMapPresetSchema.optional(),
          patternId: id.optional(),
          traffic: trafficUseSchema.optional(),
          stores: storedAsSchema.optional(),
        }),
      )
      .max(80),
  })
  .meta({ id: 'TopologyProposal' });
export type TopologyProposal = z.infer<typeof topologyProposalSchema>;

// ── advisor_plan (fast profile) ────────────────────────────────────────────────────────────────

const inputRefSchema = z.strictObject({ kind: z.enum(['input', 'preset']), id });
const argRefSchema = z.union([
  inputRefSchema,
  z.strictObject({ kind: z.enum(['entity', 'fact']), id }),
]);

const getCardsStep = z.strictObject({
  tool: z.literal('getCards'),
  cardIds: z.array(id).min(1).max(3),
});
/** CONTRACTS §3.4 SwapTarget: a node swap to a variant, or an edge made async through a queue worker. */
const swapStep = z.union([
  z.strictObject({ tool: z.literal('swapComponent'), nodeId: id, target: variantIdSchema }),
  z.strictObject({
    tool: z.literal('swapComponent'),
    edgeId: id,
    target: z.literal('queueWorker'),
  }),
]);
/** What a design review question can be about; code decides what the design shows of each (module 11, AIA-12). */
export const REVIEW_TOPICS = [
  'security',
  'reliability',
  'data_safety',
  'tenant_isolation',
  'operations',
] as const;
export const reviewTopicSchema = z.enum(REVIEW_TOPICS);
export type ReviewTopic = z.infer<typeof reviewTopicSchema>;

export const advisorStepSchema = z.union([
  z.strictObject({
    tool: z.literal('describeComponents'),
    nodeIds: z.array(id).min(1).max(12),
  }),
  z.strictObject({
    tool: z.literal('reviewDesign'),
    topics: z.array(reviewTopicSchema).min(1).max(REVIEW_TOPICS.length),
  }),
  z.strictObject({ tool: z.enum(['getArchitecture', 'findCheaper', 'suggestScenarios']) }),
  z.strictObject({
    tool: z.literal('runSurge'),
    multiplier: inputRefSchema,
    mode: z.enum(['sustained', 'burst']),
  }),
  z.strictObject({ tool: z.literal('simulate'), presetId: id }),
  z.strictObject({ tool: z.enum(['compareScaling', 'sizeNode']), nodeId: id }),
  swapStep,
  z.strictObject({ tool: z.literal('explainMetric'), claimId: id }),
  getCardsStep,
]);
export type AdvisorStep = z.infer<typeof advisorStepSchema>;

export const advisorPlanSchema = z
  .union([
    z.strictObject({ intent: z.literal('out_of_scope'), steps: z.tuple([]) }),
    z.strictObject({ intent: z.literal('concept'), steps: z.array(getCardsStep).min(1).max(4) }),
    z.strictObject({
      intent: z.enum([
        'describe_design',
        'review_design',
        'explain_metric',
        'what_if',
        'compare_options',
        'recommend_fix',
      ]),
      steps: z.array(advisorStepSchema).min(1).max(4),
    }),
  ])
  .meta({ id: 'AdvisorPlan' });
export type AdvisorPlan = z.infer<typeof advisorPlanSchema>;

// ── explanations (explain profile) ─────────────────────────────────────────────────────────────

export const claimSetSchema = z
  .strictObject({
    claimIds: z.array(id).max(40),
    prosCons: z
      .array(
        z.strictObject({
          optionId: id,
          dimension: prose(40),
          polarity: z.enum(['pro', 'con']),
          factIds: factIdsSchema,
          text: prose(400),
        }),
      )
      .max(60),
    notes: z
      .array(
        z.strictObject({
          kind: z.enum(['explain', 'consider']),
          text: prose(600),
          factIds: factIdsSchema,
        }),
      )
      .max(20),
  })
  .meta({ id: 'ClaimSet' });
export type ClaimSet = z.infer<typeof claimSetSchema>;

// ── architect_moves (design profile) ───────────────────────────────────────────────────────────

export const movePlanSchema = z
  .strictObject({
    moves: z
      .array(
        z.strictObject({
          moveId: moveIdSchema,
          targetIds: z.array(id).max(10),
          params: z.record(z.string(), argRefSchema),
          addresses: prose(200),
          rationale: prose(600),
          factIds: factIdsSchema,
        }),
      )
      .max(5),
  })
  .meta({ id: 'MovePlan' });
export type MovePlan = z.infer<typeof movePlanSchema>;

// ── review (critic profile) ────────────────────────────────────────────────────────────────────

export const reviewFindingsSchema = z
  .strictObject({
    findings: z
      .array(
        z.strictObject({
          item: prose(40),
          severity: z.enum(['error', 'warn', 'info']),
          nodeIds: z.array(id),
          rationale: prose(600),
          factIds: factIdsSchema,
          claimIds: z.array(id),
          suggestedMoveId: moveIdSchema.optional(),
          confidence: z.enum(['low', 'medium', 'high']),
        }),
      )
      .max(20),
  })
  .meta({ id: 'ReviewFindings' });
export type ReviewFindings = z.infer<typeof reviewFindingsSchema>;

/** The output schema of every task (module 11 §2.4); contract check 9 runs over these. */
export const TASK_OUTPUT_SCHEMA = {
  extract: requirementSpecSchema,
  topology: topologyProposalSchema,
  advisor_plan: advisorPlanSchema,
  advisor_answer: claimSetSchema,
  report: claimSetSchema,
  draft_explain: claimSetSchema,
  architect_explain: claimSetSchema,
  architect_moves: movePlanSchema,
  review: reviewFindingsSchema,
} as const satisfies Record<TaskId, z.ZodType>;
export type TaskOutput<T extends TaskId> = z.infer<(typeof TASK_OUTPUT_SCHEMA)[T]>;

// ── The rates and bound card (§3.8 RatesCard, module 09 client specification) ─────────────────

/** USD per million tokens, finite, nonnegative, at most six decimals (so micro-USD arithmetic stays exact). */
const usdPerMTok = z
  .number()
  .nonnegative()
  .refine((v) => Number.isFinite(v) && Math.abs(v * 1e6 - Math.round(v * 1e6)) < 1e-6, {
    message: 'At most six decimals',
  });
const confirmation = { source: prose(300), confirmedAt: z.iso.date() };

export const ratesCardSchema = z
  .strictObject({
    version: z.string().min(1).max(64),
    /** 2,048: the allowance for estimates only, never a bound. */
    estimateOverheadTokens: z.number().int().min(0),
    models: z.record(
      z.string().min(1).max(200),
      z.strictObject({
        rate: z
          .strictObject({
            inputUsdPerMTok: usdPerMTok,
            outputUsdPerMTok: usdPerMTok,
            ...confirmation,
          })
          .nullable(),
        /** Source 1: the organisers' confirmed billing bound for this route. */
        billingBound: z
          .strictObject({
            overheadTokens: z.number().int().min(0),
            maxAttempts: z.number().int().min(1),
            servedBy: z.tuple([z.string().min(1)], z.string().min(1)),
            ...confirmation,
          })
          .nullable(),
      }),
    ),
    /** Source 2: organiser-enforced hard caps; a card without `failClosed: true` fails to load. */
    hardCaps: z
      .discriminatedUnion('mode', [
        z.strictObject({
          mode: z.literal('per_class'),
          probeUsd: z.number().positive(),
          nonDemoUsd: z.number().positive(),
          demoUsd: z.number().positive(),
          failClosed: z.literal(true),
          ...confirmation,
        }),
        z.strictObject({
          mode: z.literal('single_key'),
          capUsd: z.number().positive(),
          failClosed: z.literal(true),
          ...confirmation,
        }),
      ])
      .nullable(),
    proxyHeaders: z
      .strictObject({ omittedAttemptCountsMeanZero: z.literal(true), ...confirmation })
      .nullable(),
    /**
     * Proposal P-1 of module 09: the app-side hard cap accepted as a bound source (`app_cap`) for this deployment.
     * Null until the team records that decision; `local` (a developer's own key) accepts the app cap regardless.
     */
    appCap: z.strictObject(confirmation).nullable(),
  })
  .meta({ id: 'RatesCard' });
export type RatesCard = z.infer<typeof ratesCardSchema>;

// ── Fixture library (GD-8): ai/fixtures/<task>/<scenarioId>/<attempt>.json ───────────────────

export const FIXTURE_SCENARIO_PATTERN = /^[A-Za-z0-9_.-]{1,80}$/;
export const fixtureScenarioIdSchema = z.string().regex(FIXTURE_SCENARIO_PATTERN);

export const llmFixtureSchema = z
  .strictObject({
    /** What the synthetic case stands for; fixtures are written by the team, never copied from live output. */
    description: prose(300),
    match: z.strictObject({
      task: taskIdSchema,
      scenarioId: fixtureScenarioIdSchema,
      promptVersion: z.string().regex(/^[a-z_]+@v\d+$/),
    }),
    status: z.enum(['ok', 'refused', 'incomplete', 'invalid', 'error']),
    /** The task output (`ok`), deliberately invalid output (`invalid`), partial text (`incomplete`) or null. */
    response: z.unknown(),
    usage: z
      .strictObject({
        inputTokens: z.number().int().min(0),
        outputTokens: z.number().int().min(0),
      })
      .nullable(),
  })
  .meta({ id: 'LlmFixture' });
export type LlmFixture = z.infer<typeof llmFixtureSchema>;

/** `ai/fixtures/index.json`: lookup key (`text:<sha256>`, `<kind>:<inputHash>`, `<kind>:default`) → scenario. */
export const fixtureIndexSchema = z.record(
  z.string().regex(/^(text:[0-9a-f]{64}|[a-z]+:[0-9a-zA-Z_.-]+)$/),
  fixtureScenarioIdSchema,
);
export type FixtureIndex = z.infer<typeof fixtureIndexSchema>;
