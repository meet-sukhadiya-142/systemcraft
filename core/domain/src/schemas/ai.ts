import { z } from 'zod';
import { idSchema } from '../ids.js';
import { REQUIREMENT_MAX, codePointLength } from '../text.js';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { inputOriginSchema, moveIdSchema } from './graph.js';

// CONTRACTS §3.6–§3.7: the subset of the AI artefacts that modules 05 and 08 serve and render. The producers
// (modules 10, 11 and 13) own their meaning; these schemas let routes and the preview worker carry them.

/** Knowledge IDs are slugs from the pinned knowledge bundle (§3.6). Capabilities are dotted (`payments.checkout`). */
export const traitIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, 'Expected a trait ID');
export type TraitId = z.infer<typeof traitIdSchema>;
export const capabilityIdSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/, 'Expected a capability ID');
export type CapabilityId = z.infer<typeof capabilityIdSchema>;
export const domainIdSchema = z.enum([
  'flash_sale',
  'marketplace',
  'data_pipeline',
  'saas',
  'generic',
]);

export const STATED_INPUTS = [
  'rps',
  'peakMultiplier',
  'peakDurationSec',
  'peaksPerMonth',
  'budgetUsd',
  'maxLatencyMs',
  'readShare',
  'payloadKB',
  /** What each call to an outside service sends, when the requirement gives it a size of its own. */
  'callPayloadKB',
  /** The size of the files users open: `images of 80 KB`. */
  'filePayloadKB',
  'cacheHitRatio',
  'recordsPerFile',
  'rateLimitRps',
  'sendRatePerSec',
  /** How late work may finish that nobody waits for: `graded within 5 minutes`. */
  'asyncTargetSec',
  /** Work that comes in one go: `40 million records every night, loaded within 3 hours`. */
  'batchRecords',
  'batchWindowSec',
  'batchRunsPerMonth',
  /** How long somebody else's system takes to answer. The only input a requirement may give several of. */
  'providerLatencyMs',
  /** The work one record or message takes. */
  'itemWorkMs',
  /** How busy every part may be: `every part must stay below 70% load`. Only the two modes of the engine exist. */
  'maxUtilisation',
  /** How much of the work goes to one item: `one famous lot takes 20% of all bids`. */
  'hotKeyShare',
] as const;

const summarySchema = z.string().refine((value) => codePointLength(value) <= REQUIREMENT_MAX, {
  message: `At most ${REQUIREMENT_MAX} characters`,
  params: { [ISSUE_CODE_PARAM]: 'E_TEXT_LIMIT', max: REQUIREMENT_MAX },
});

export const requirementSpecSchema = z
  .strictObject({
    domain: domainIdSchema,
    summary: summarySchema,
    capabilities: z
      .array(z.strictObject({ id: capabilityIdSchema, level: z.enum(['must', 'should']) }))
      .max(100),
    stated: z
      .array(
        z.strictObject({
          name: z.enum(STATED_INPUTS),
          inputId: z.string().max(100),
          subject: capabilityIdSchema.optional(),
        }),
      )
      .max(100),
    unmapped: z.array(z.string().max(500)).max(100),
    assumptions: z.array(z.string().max(500)).max(100),
  })
  .meta({ id: 'RequirementSpec' });
export type RequirementSpec = z.infer<typeof requirementSpecSchema>;

/** [GD-22] One immutable revision of a project's confirmed requirement; never part of the engine hash. */
export const confirmedRequirementSchema = z
  .strictObject({
    rev: z.number().int().min(1),
    spec: requirementSpecSchema,
    traits: z.array(traitIdSchema).max(100),
    source: z.enum(['draft', 'user', 'sample']),
    confirmed: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ConfirmedRequirement' });
export type ConfirmedRequirement = z.infer<typeof confirmedRequirementSchema>;

// ── G0: parsed quantities and clarifications (§3.7, A§10.5) ────────────────────────────────────

/** UTF-16 offsets into the NFC-normalised requirement text, end-exclusive. */
const textSpanSchema = z
  .tuple([z.number().int().min(0), z.number().int().min(0)])
  .refine(([start, end]) => end > start, { message: 'A span ends after it starts' });
const statedInputSchema = z.enum(STATED_INPUTS);
const textHashSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const parsedSpanSchema = z.strictObject({
  inputId: z.string().max(100),
  span: textSpanSchema,
  value: z.number(),
  unit: z.string().max(40),
  /** Fields the surrounding words allow, for example `budgetUsd`. */
  candidateFields: z.array(z.string().max(40)).max(20),
  /** `p99 300 ms` → 99. The engine checks mean latency, so such a span never binds on its own. */
  percentile: z.number().min(0).max(100).optional(),
  binding: z
    .union([
      z.strictObject({ field: z.string().max(40), by: z.enum(['code', 'model']) }),
      z.strictObject({ rejected: z.string().max(200) }),
    ])
    .nullable(),
});
export type ParsedSpan = z.infer<typeof parsedSpanSchema>;

const optionLabel = z.string().min(1).max(200);
const spanIndex = z.number().int().min(0);

/** Every offered option is representable by the engine: there is no "leave latency unconstrained". */
export const clarificationOptionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('use_span'),
    spanIndex,
    /** The field to bind when the span has several candidates; the item's own field otherwise. */
    field: z.string().max(40).optional(),
    label: optionLabel,
  }),
  z.strictObject({
    kind: z.literal('use_value'),
    value: z.number(),
    unit: z.string().max(40),
    label: optionLabel,
  }),
  z.strictObject({
    kind: z.literal('typed'),
    unit: z.string().max(40),
    min: z.number(),
    max: z.number(),
    label: optionLabel,
  }),
  z.strictObject({ kind: z.literal('not_a_requirement'), spanIndex, label: optionLabel }),
]);
export type ClarificationOption = z.infer<typeof clarificationOptionSchema>;

export const clarificationSchema = z
  .strictObject({
    clarificationId: idSchema('clr'),
    textHash: textHashSchema,
    items: z
      .array(
        z.strictObject({
          itemId: z.string().max(100),
          field: z.string().max(40),
          subject: capabilityIdSchema.optional(),
          spans: z.array(textSpanSchema).max(20),
          kind: z.enum(['conflict', 'unbound_quantity', 'missing_required', 'unsupported_target']),
          message: z.string().min(1).max(500),
          options: z.array(clarificationOptionSchema).min(1).max(20),
        }),
      )
      .min(1)
      .max(50),
  })
  .meta({ id: 'Clarification' });
export type Clarification = z.infer<typeof clarificationSchema>;

export const g0ReportSchema = z
  .strictObject({
    spans: z.array(parsedSpanSchema),
    resolved: z.array(
      z.strictObject({
        name: statedInputSchema,
        value: z.number(),
        unit: z.string().max(40),
        /** Null for a value typed as an answer. */
        span: textSpanSchema.nullable(),
        subject: capabilityIdSchema.optional(),
        origin: inputOriginSchema,
      }),
    ),
    /** Domain-profile defaults, applied last and only to fields nothing else set; `pointer` is into the document. */
    assumed: z.array(
      z.strictObject({
        pointer: z.string().max(100),
        value: z.union([z.number(), z.string(), z.boolean()]),
        origin: z.literal('profile_default'),
      }),
    ),
    missing: z.array(z.string()),
    conflicts: z.array(z.strictObject({ name: z.string(), spans: z.array(textSpanSchema) })),
    status: z.enum(['pass', 'needs_confirmation']),
    clarification: clarificationSchema.nullable(),
  })
  .refine((report) => report.clarification === null || report.status === 'needs_confirmation', {
    message: 'A raised clarification needs confirmation',
    path: ['status'],
  })
  .meta({ id: 'G0Report' });
export type G0Report = z.infer<typeof g0ReportSchema>;

// ── Rendered answers (G7: every number links to a stored run) ──────────────────────────────────

export const renderedSegmentSchema = z.union([
  z.strictObject({ kind: z.literal('text'), text: z.string() }),
  z.strictObject({
    kind: z.literal('metric'),
    claimId: z.string(),
    display: z.string(),
    links: z.array(z.strictObject({ runId: idSchema('run'), pointer: z.string() })),
  }),
  z.looseObject({
    kind: z.literal('price'),
    priceId: z.string(),
    display: z.string(),
    sourceUrl: z.string(),
    retrievedAt: z.string(),
  }),
  z.strictObject({
    kind: z.literal('citation'),
    factId: z.string(),
    cardId: z.string(),
    sourceUrl: z.string(),
  }),
]);
export type RenderedSegment = z.infer<typeof renderedSegmentSchema>;

export const renderedAnswerSchema = z
  .strictObject({
    segments: z.array(renderedSegmentSchema),
    withheldClaims: z.number().int().min(0),
    origin: z.enum(['fixture', 'live', 'replay']),
  })
  .meta({ id: 'RenderedAnswer' });
export type RenderedAnswer = z.infer<typeof renderedAnswerSchema>;

// ── Findings and coverage (G4, G5, R1) ─────────────────────────────────────────────────────────

/** A finding for unsaved state (the preview worker, a review in progress): no ID and no target yet. */
export const computedFindingSchema = z
  .strictObject({
    source: z.enum(['checklist', 'reviewer']),
    item: z.string(),
    severity: z.enum(['error', 'warn', 'info']),
    nodeIds: z.array(z.string()),
    message: z.union([renderedAnswerSchema, z.string()]),
    fixMoveId: moveIdSchema.optional(),
  })
  .meta({ id: 'ComputedFinding' });
export type ComputedFinding = z.infer<typeof computedFindingSchema>;

export const findingTargetSchema = z.union([
  z.strictObject({ kind: z.literal('version'), versionId: idSchema('ver') }),
  z.strictObject({
    kind: z.literal('proposal'),
    proposalId: idSchema('prp'),
    appliedVersionId: idSchema('ver').nullable(),
  }),
]);

export const findingSchema = computedFindingSchema
  .extend({
    findingId: idSchema('fnd'),
    status: z.enum(['open', 'dismissed', 'fixed']),
    target: findingTargetSchema,
  })
  .meta({ id: 'Finding' });
export type Finding = z.infer<typeof findingSchema>;

export const coverageReportSchema = z
  .strictObject({
    capabilities: z.array(
      z.strictObject({
        id: capabilityIdSchema,
        level: z.enum(['must', 'should']),
        status: z.enum(['covered', 'gap']),
        /** Node IDs, edge IDs and JSON pointers behind the outcome. */
        evidence: z.array(z.string()),
        /** [GD, module 10] Why a capability is a gap. */
        reason: z.string().optional(),
      }),
    ),
    /**
     * [GD, module 10] The MUST and MUST NOT rules of the pinned policy: a violated one is a hard block on
     * recommendation, search and Architect apply, like a must-capability gap (KNW-FR-14).
     */
    rules: z
      .array(
        z.strictObject({
          ruleId: z.string(),
          level: z.enum(['MUST', 'MUST_NOT']),
          status: z.enum(['kept', 'violated', 'not_applicable']),
          evidence: z.array(z.string()),
          reason: z.string().optional(),
        }),
      )
      .optional(),
    mustCoverage: z.union([z.number(), z.literal('not_assessed')]),
    status: z.enum(['pass', 'gaps', 'not_assessed']),
  })
  .meta({ id: 'CoverageReport' });
export type CoverageReport = z.infer<typeof coverageReportSchema>;

// ── Read models (§5.9); the producing pipelines (modules 11, 13) own the inner shapes ─────────

export const advisorMessageSchema = z
  .looseObject({
    messageId: idSchema('msg'),
    threadId: idSchema('thr'),
    versionId: idSchema('ver').nullable(),
    role: z.enum(['user', 'assistant']),
    question: z.string().optional(),
    answer: renderedAnswerSchema.optional(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdvisorMessage' });
export type AdvisorMessage = z.infer<typeof advisorMessageSchema>;

export const decisionReportSchema = z
  .looseObject({
    reportId: idSchema('rpt'),
    /** The job that wrote it, added when it is read: its origin and charge are the job's. */
    jobId: idSchema('job').optional(),
    scenarioSetId: z.string(),
    question: z.string(),
    narrative: renderedAnswerSchema,
    status: z.enum(['complete', 'degraded']),
    versions: z.record(z.string(), z.string()),
  })
  .meta({ id: 'DecisionReport' });
export type DecisionReport = z.infer<typeof decisionReportSchema>;

/** Bound to one clarification and to the exact text it was raised on (§3.7). */
export const clarificationAnswersSchema = z.strictObject({
  clarificationId: z.string().max(100),
  sourceJobId: idSchema('job'),
  textHash: z.string().regex(/^[0-9a-f]{64}$/),
  items: z
    .array(
      z.strictObject({
        itemId: z.string().max(100),
        optionIndex: z.number().int().min(0),
        value: z.number().optional(),
      }),
    )
    .max(50),
});
export type ClarificationAnswers = z.infer<typeof clarificationAnswersSchema>;
