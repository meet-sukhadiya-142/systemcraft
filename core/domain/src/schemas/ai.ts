import { z } from 'zod';
import { idSchema } from '../ids.js';
import { REQUIREMENT_MAX, codePointLength } from '../text.js';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { moveIdSchema } from './graph.js';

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
  'cacheHitRatio',
  'recordsPerFile',
  'rateLimitRps',
  'sendRatePerSec',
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
