import { z } from 'zod';
import { capabilityIdSchema, domainIdSchema, traitIdSchema } from './ai.js';
import {
  componentTypeIdSchema,
  constraintsSchema,
  moveIdSchema,
  nodePoliciesSchema,
  variantIdSchema,
  workloadSchema,
} from './graph.js';
import { classMapPresetSchema, taskIdSchema } from './llm.js';

// CONTRACTS §3.6 knowledge, with §3.5 PolicyContext, §3.7 Counterfactual and §7 KnowledgeSubset. The data lives in
// core/knowledge/data and is validated by its loader (module 10); these schemas fix the shapes every module shares.

const nonEmpty = <T extends z.ZodType>(item: T) => z.tuple([item], item);
const text = (max: number) => z.string().min(1).max(max);

/** Component cards are keyed by family (`apiGateway`), pattern cards by kebab-case slug (`cache-aside`). */
export const cardIdSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{1,63}$/, 'Expected a card ID');
export const factIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/, 'Expected a fact ID');
/** `key=value` over a variant's configuration, for example `deployment=multiAzInstance`. */
export const factConditionSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9]*=[^=\s]+$/, 'Expected key=value');
const aliasSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9 ./()+-]{0,39}$/, 'Aliases are lowercase, 1–40 characters');
const isoDate = z.iso.date();

/** [GD] `variants: 'all'` = every variant of the card's family (component facts) or any design (pattern facts). */
export const factSchema = z
  .strictObject({
    factId: factIdSchema,
    cardId: cardIdSchema,
    subject: text(120),
    variants: z.union([z.literal('all'), nonEmpty(variantIdSchema)]),
    conditions: z.array(factConditionSchema).max(8),
    dimension: text(40),
    statement: text(500),
    sourceUrl: z.url({ protocol: /^https$/ }),
    sourceTitle: text(200),
    retrievedAt: isoDate,
  })
  .meta({ id: 'Fact' });
export type Fact = z.infer<typeof factSchema>;

/** Chapter-level pointer to the team's copies of the books; never text (D-25, D-27). */
export const bookRefSchema = z.strictObject({
  volume: z.union([z.literal(1), z.literal(2)]),
  chapter: z.number().int().min(1).max(30),
});
export type BookRef = z.infer<typeof bookRefSchema>;

export const RUBRIC_DIMENSIONS = [
  'effort',
  'consistency',
  'coldStart',
  'schemaRigidity',
  'accessPatternRigidity',
  'elasticity',
  'scalingCeiling',
  'lockIn',
  'migrationEffort',
] as const;
export const rubricDimensionSchema = z.enum(RUBRIC_DIMENSIONS);
export type RubricDimension = z.infer<typeof rubricDimensionSchema>;

export const rubricScoreSchema = z.strictObject({
  score: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  justification: text(300),
  factIds: z.array(factIdSchema).max(10),
});
export type RubricScore = z.infer<typeof rubricScoreSchema>;

const reviewFields = {
  author: text(60),
  /** Empty until a second person who is not the author has reopened every URL (KNW-NFR-05). */
  reviewer: z.string().max(60),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  lastChecked: isoDate,
};

export const componentCardSchema = z
  .strictObject({
    cardId: cardIdSchema,
    kind: z.literal('component'),
    family: componentTypeIdSchema,
    variants: z.array(variantIdSchema).min(1),
    title: text(80),
    aliases: z.array(aliasSchema).max(8),
    profile: text(1200),
    facts: z.array(factSchema),
    rubric: z
      .record(variantIdSchema, z.partialRecord(rubricDimensionSchema, rubricScoreSchema))
      .optional(),
    ...reviewFields,
  })
  .meta({ id: 'ComponentCard' });
export type ComponentCard = z.infer<typeof componentCardSchema>;

export const PATTERN_INPUTS = ['rateLimitRps', 'sendRatePerSec', 'recordsPerFile'] as const;
export const patternInputSchema = z.enum(PATTERN_INPUTS);
export type PatternInput = z.infer<typeof patternInputSchema>;

/** Every number a pattern contributes: a labelled constant (shown as Assumed) or a typed user input (finding 18). */
export const presetNumberSchema = z.union([
  z.strictObject({ value: z.number(), rationale: text(300) }),
  z.strictObject({ input: patternInputSchema }),
]);
export type PresetNumber = z.infer<typeof presetNumberSchema>;

export const edgePresetSchema = z.strictObject({
  share: z
    .strictObject({ read: presetNumberSchema.optional(), write: presetNumberSchema.optional() })
    .optional(),
  callsPerRequest: presetNumberSchema.optional(),
  retry: z.strictObject({ maxRetries: z.number(), failureRate: presetNumberSchema }).optional(),
});
export const sinkPresetSchema = z.strictObject({
  rateLimitRps: presetNumberSchema.optional(),
  sendRatePerSec: presetNumberSchema.optional(),
  baseLatencyMs: presetNumberSchema.optional(),
});

export const patternCardSchema = z
  .strictObject({
    cardId: cardIdSchema,
    kind: z.literal('pattern'),
    title: text(80),
    aliases: z.array(aliasSchema).max(8),
    problem: text(600),
    triggers: z.strictObject({
      traits: z.array(traitIdSchema).optional(),
      metrics: z.array(text(80)).optional(),
    }),
    fragmentDsl: text(2000),
    engineEffect: text(800),
    companions: z.array(cardIdSchema),
    tradeOffs: z.array(text(400)),
    antiPatterns: z.array(text(400)),
    facts: z.array(factSchema),
    defaults: z.strictObject({
      edgeClassMap: z.record(z.string(), classMapPresetSchema).optional(),
      batchUnit: z.record(z.string(), z.enum(['record', 'file'])).optional(),
      policies: z.record(z.string(), nodePoliciesSchema).optional(),
      edges: z.record(z.string(), edgePresetSchema).optional(),
      sinks: z.record(z.string(), sinkPresetSchema).optional(),
    }),
    requiredInputs: z.array(patternInputSchema),
    requiredFactIds: z.array(factIdSchema),
    bookRefs: z.array(bookRefSchema).optional(),
    ...reviewFields,
  })
  .meta({ id: 'PatternCard' });
export type PatternCard = z.infer<typeof patternCardSchema>;

export const knowledgeCardSchema = z
  .discriminatedUnion('kind', [componentCardSchema, patternCardSchema])
  .meta({ id: 'KnowledgeCard' });
export type KnowledgeCard = z.infer<typeof knowledgeCardSchema>;

export const ruleIdSchema = z.string().regex(/^TR-\d{2}$/, 'Expected TR-nn');

/** [GD] A conjunction: every `when` trait must be active. MUST_NOT `patternIds` are the excluded patterns. */
export const traitRuleSchema = z
  .strictObject({
    ruleId: ruleIdSchema,
    when: z.array(traitIdSchema).min(1),
    level: z.enum(['MUST', 'SHOULD', 'MUST_NOT']),
    then: text(300),
    predicateId: text(64),
    patternIds: z.array(cardIdSchema),
    factIds: nonEmpty(factIdSchema),
  })
  .meta({ id: 'TraitRule' });
export type TraitRule = z.infer<typeof traitRuleSchema>;

export const capabilitySchema = z
  .strictObject({
    id: capabilityIdSchema,
    label: text(80),
    predicateId: text(64),
    description: text(500),
    ruleIds: z.array(ruleIdSchema),
    patternIds: nonEmpty(cardIdSchema),
  })
  .meta({ id: 'Capability' });
export type Capability = z.infer<typeof capabilitySchema>;

export const dimensionSetSchema = z.strictObject({
  comparison: z.string().regex(/^[a-z][a-z_]{1,39}$/),
  dimensions: z.array(text(40)).min(1),
});
export type DimensionSet = z.infer<typeof dimensionSetSchema>;

export const domainProfileSchema = z
  .strictObject({
    domain: domainIdSchema,
    workload: workloadSchema.partial(),
    peak: workloadSchema.shape.peak,
    constraints: constraintsSchema.pick({ maxLatencyMs: true, feasibilityMode: true }).partial(),
    traits: z.array(traitIdSchema),
  })
  .meta({ id: 'DomainProfile' });
export type DomainProfile = z.infer<typeof domainProfileSchema>;

export const referenceSystemSchema = z
  .strictObject({
    id: z.string().regex(/^[A-Z][A-Z0-9-]{1,15}$/),
    title: text(120),
    domain: domainIdSchema,
    traits: z.array(traitIdSchema),
    scaleBand: z.enum(['S', 'M', 'L']),
    dsl: text(6000),
    rationale: text(2000),
    expectedInsights: z.array(text(600)).min(1),
  })
  .meta({ id: 'ReferenceSystem' });
export type ReferenceSystem = z.infer<typeof referenceSystemSchema>;

export const traitDefinitionSchema = z.strictObject({
  id: traitIdSchema,
  definition: text(400),
  /** Detection hints for extraction and review: words and metric conditions that suggest the trait. */
  hints: z.array(text(120)).max(12),
});
export type TraitDefinition = z.infer<typeof traitDefinitionSchema>;

export const checklistRuleIdSchema = z
  .string()
  .regex(/^(REL|SCL|PERF|COST|SEC|DATA|TEN|OPS)-\d{2}$/, 'Expected a checklist rule ID');

export const checklistRuleSchema = z
  .strictObject({
    ruleId: checklistRuleIdSchema,
    category: z.enum(['REL', 'SCL', 'PERF', 'COST', 'SEC', 'DATA', 'TEN', 'OPS']),
    priority: z.enum(['P0', 'P1']),
    predicateId: text(64),
    condition: text(300),
    severity: z.enum(['error', 'warning', 'info']),
    escalate: z
      .strictObject({ to: z.literal('error'), whenTraits: z.array(traitIdSchema).min(1) })
      .optional(),
    thresholds: z.record(z.string(), z.number()).optional(),
    fix: z.strictObject({ moveId: moveIdSchema.optional(), text: text(200) }),
    factIds: z.array(factIdSchema),
  })
  .meta({ id: 'ChecklistRule' });
export type ChecklistRule = z.infer<typeof checklistRuleSchema>;

export const judgementItemSchema = z.strictObject({
  id: z.enum(['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8']),
  question: text(300),
});
export type JudgementItem = z.infer<typeof judgementItemSchema>;

export const knowledgeSchema = z
  .strictObject({
    version: z.string().min(1).max(64),
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    cards: z.array(knowledgeCardSchema),
    traits: z.array(traitDefinitionSchema),
    rules: z.array(traitRuleSchema),
    capabilities: z.array(capabilitySchema),
    dimensionSets: z.array(dimensionSetSchema),
    profiles: z.array(domainProfileSchema),
    referenceSystems: z.array(referenceSystemSchema),
    checklist: z.array(checklistRuleSchema),
    judgement: z.array(judgementItemSchema),
  })
  .meta({ id: 'Knowledge' });
export type Knowledge = z.infer<typeof knowledgeSchema>;

/** CONTRACTS §7: what G4, G5 and policyFor read in the browser worker. */
export const knowledgeSubsetSchema = knowledgeSchema
  .pick({ digest: true, traits: true, rules: true, capabilities: true, checklist: true })
  .meta({ id: 'KnowledgeSubset' });
export type KnowledgeSubset = z.infer<typeof knowledgeSubsetSchema>;

// ── Requirement predicates and the pinned policy (§3.5, §3.6) ──────────────────────────────────

export const predicateOutcomeSchema = z
  .strictObject({
    predicateId: z.string(),
    status: z.enum(['pass', 'fail', 'not_applicable']),
    evidence: z.strictObject({
      nodeIds: z.array(z.string()),
      edgeIds: z.array(z.string()),
      pointers: z.array(z.string()),
    }),
    reason: z.string().optional(),
  })
  .meta({ id: 'PredicateOutcome' });
export type PredicateOutcome = z.infer<typeof predicateOutcomeSchema>;

export const searchLockSchema = z.strictObject({
  nodeId: z.string(),
  what: z.enum(['tier', 'count', 'variant']),
});
export type SearchLock = z.infer<typeof searchLockSchema>;

/** [GD] The pinned requirement policy every eligibility decision uses; built per request or job (finding 13). */
export const policyContextSchema = z
  .strictObject({
    requirementRev: z.number().int().min(1).nullable(),
    source: z.enum(['confirmed', 'proposed', 'none']),
    capabilities: z.array(
      z.strictObject({
        id: capabilityIdSchema,
        level: z.enum(['must', 'should']),
        predicateId: z.string(),
      }),
    ),
    traits: z.array(traitIdSchema),
    rules: z.array(traitRuleSchema),
    locks: z.array(searchLockSchema),
    knowledgeDigest: z.string(),
  })
  .meta({ id: 'PolicyContext' });
export type PolicyContext = z.infer<typeof policyContextSchema>;

/** [GD] Engine break-even inputs for COST-04/COST-06, computed by the server after a save. */
export const counterfactualSchema = z
  .strictObject({
    ruleId: z.enum(['COST-04', 'COST-06']),
    nodeId: z.string(),
    change: z.enum(['swap_to_lambda', 'dynamo_capacity_mode']),
    currentMicroUsd: z.number().int(),
    alternativeMicroUsd: z.number().int().nullable(),
    alternativeRunId: z.string(),
  })
  .meta({ id: 'Counterfactual' });
export type Counterfactual = z.infer<typeof counterfactualSchema>;

// ── Retrieval (§3.6, A§10.4.2) ─────────────────────────────────────────────────────────────────

export const retrievalRequestSchema = z
  .strictObject({
    task: taskIdSchema,
    traits: z.array(traitIdSchema),
    capabilities: z.array(capabilityIdSchema),
    domain: domainIdSchema,
    scaleBand: z.string(),
    variants: z.array(variantIdSchema),
    dimensions: z.array(z.string()),
    /** Concept questions only: the validated `getCards` IDs; empty otherwise. */
    cardIds: z.array(cardIdSchema),
  })
  .meta({ id: 'RetrievalRequest' });
export type RetrievalRequest = z.infer<typeof retrievalRequestSchema>;

export const conceptCatalogEntrySchema = z
  .strictObject({
    cardId: cardIdSchema,
    kind: z.enum(['component', 'pattern']),
    title: z.string(),
    aliases: z.array(z.string()),
  })
  .meta({ id: 'ConceptCatalogEntry' });
export type ConceptCatalogEntry = z.infer<typeof conceptCatalogEntrySchema>;

export const retrievalManifestSchema = z
  .strictObject({
    task: taskIdSchema,
    knowledgeDigest: z.string(),
    factIds: z.array(z.string()),
    exampleIds: z.array(z.string()),
    scores: z.record(z.string(), z.number()),
    filtered: z.array(z.strictObject({ id: z.string(), reason: z.string() })),
    gaps: z.array(z.string()),
  })
  .meta({ id: 'RetrievalManifest' });
export type RetrievalManifest = z.infer<typeof retrievalManifestSchema>;

export const knowledgeContextSchema = z
  .strictObject({
    facts: z.array(factSchema),
    patterns: z.array(patternCardSchema),
    rules: z.array(traitRuleSchema),
    examples: z.array(referenceSystemSchema),
    manifest: retrievalManifestSchema,
  })
  .meta({ id: 'KnowledgeContext' });
export type KnowledgeContext = z.infer<typeof knowledgeContextSchema>;
