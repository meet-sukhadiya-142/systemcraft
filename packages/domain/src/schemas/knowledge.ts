import { z } from 'zod';
import { Sha256Hex } from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { DateOrTimestamp } from './common.js';
import {
  ComponentTypeId,
  Constraints,
  MoveId,
  NodePolicies,
  VariantId,
  Workload,
} from './graph.js';

// CONTRACTS §3.6 [GD] knowledge.

export const TraitId = z.string().min(1);
export type TraitId = z.infer<typeof TraitId>;
export const CapabilityId = z.string().min(1);
export type CapabilityId = z.infer<typeof CapabilityId>;
export const DomainId = z.enum(['flash_sale', 'marketplace', 'data_pipeline', 'saas', 'generic']);
export type DomainId = z.infer<typeof DomainId>;

/** §3.7 [GD]; declared here because retrieval (§3.6) is keyed by task. */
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
export const TaskId = z.enum(TASK_IDS);
export type TaskId = z.infer<typeof TaskId>;

/** §3.7; declared here because pattern defaults (§3.6) use it. B.5 'w→r', 'w→rw'; B.6 'r→w,w→w'. */
export const ClassMapPreset = z.enum(['w_to_r', 'w_to_rw', 'rw_to_w']);
export type ClassMapPreset = z.infer<typeof ClassMapPreset>;

/** `[string, ...string[]]`: at least one fact. */
export const FactIds = z.tuple([z.string().min(1)], z.string().min(1));
export type FactIds = z.infer<typeof FactIds>;

/** A fact's source is an official page on an allow-listed domain (A§10.4.3 rule 4); a book never is. */
export const FACT_SOURCE_HOSTS = [
  'docs.aws.amazon.com',
  'aws.amazon.com',
  'learn.microsoft.com',
] as const;
export const FactSourceUrl = z.url({
  protocol: /^https$/,
  hostname: /^(?:docs\.aws\.amazon\.com|aws\.amazon\.com|learn\.microsoft\.com)$/,
});

/** [errata 2026-12-19] 'all' = every variant of the card's family (or any design, for pattern facts); never an empty list. */
export const VariantScope = z.union([z.literal('all'), z.tuple([VariantId], VariantId)]);
export type VariantScope = z.infer<typeof VariantScope>;

export const Fact = z.strictObject({
  factId: z.string().min(1),
  cardId: z.string().min(1),
  subject: z.string(),
  variants: VariantScope,
  /** All must hold, e.g. 'deployment=multiAzInstance'; [] = unconditional. */
  conditions: z.array(z.string()),
  dimension: z.string(),
  statement: z.string(),
  sourceUrl: FactSourceUrl,
  sourceTitle: z.string(),
  retrievedAt: DateOrTimestamp,
});
export type Fact = z.infer<typeof Fact>;

/** Chapter-level pointer to Xu, System Design Interview (Vol. 1 2nd ed., Vol. 2). Never text (D-25, D-27). */
export const BookRef = z.strictObject({
  volume: z.union([z.literal(1), z.literal(2)]),
  chapter: z.number().int().positive(),
});
export type BookRef = z.infer<typeof BookRef>;

export const RubricDimension = z.enum([
  'effort',
  'consistency',
  'coldStart',
  'schemaRigidity',
  'accessPatternRigidity',
  'elasticity',
  'scalingCeiling',
  'lockIn',
  'migrationEffort',
]);
export type RubricDimension = z.infer<typeof RubricDimension>;

export const RubricScore = z.strictObject({
  score: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  justification: z.string(),
  factIds: z.array(z.string()),
});
export type RubricScore = z.infer<typeof RubricScore>;

const CardStewardship = {
  author: z.string(),
  reviewer: z.string(),
  version: z.string(),
  lastChecked: DateOrTimestamp,
};

export const CONCEPT_ALIASES_MAX = 8;
export const CONCEPT_ALIAS_MAX_LENGTH = 40;
const ConceptAlias = z
  .string()
  .min(1)
  .max(CONCEPT_ALIAS_MAX_LENGTH)
  .refine((alias) => alias === alias.toLowerCase(), { message: 'Aliases are lowercase' });

/**
 * A card's other names, shown to the `advisor_plan` model in the concept catalog (§7, A§10.4.2): ≤ 8, lowercase, 1–40
 * characters, unique within the card; `Knowledge` also rejects one equal to another card's ID.
 */
export const ConceptAliases = z
  .array(ConceptAlias)
  .max(CONCEPT_ALIASES_MAX)
  .refine((aliases) => new Set(aliases).size === aliases.length, {
    message: 'Aliases are unique within a card',
  });

/** One card per palette family; facts are scoped by `variants` and `conditions`, rubric scores per variant. */
export const ComponentCard = z.strictObject({
  cardId: z.string().min(1),
  kind: z.literal('component'),
  family: ComponentTypeId,
  variants: z.array(VariantId),
  title: z.string(),
  /** e.g. 'key-value store', 'dynamodb'. */
  aliases: ConceptAliases,
  profile: z.string(),
  facts: z.array(Fact),
  rubric: z.record(VariantId, z.partialRecord(RubricDimension, RubricScore)).optional(),
  ...CardStewardship,
});
export type ComponentCard = z.infer<typeof ComponentCard>;

export const PatternInput = z.enum(['rateLimitRps', 'sendRatePerSec', 'recordsPerFile']);
export type PatternInput = z.infer<typeof PatternInput>;

/** Every number a pattern contributes (finding 18): a sourced constant or a typed user input, never a model value. */
export const PresetNumber = z.union([
  z.strictObject({ value: z.number(), rationale: z.string() }),
  z.strictObject({ input: PatternInput }),
]);
export type PresetNumber = z.infer<typeof PresetNumber>;

export const EdgePreset = z.strictObject({
  share: z
    .strictObject({ read: PresetNumber.optional(), write: PresetNumber.optional() })
    .optional(),
  callsPerRequest: PresetNumber.optional(),
  retry: z.strictObject({ maxRetries: z.number(), failureRate: PresetNumber }).optional(),
});
export type EdgePreset = z.infer<typeof EdgePreset>;

export const SinkPreset = z.strictObject({
  rateLimitRps: PresetNumber.optional(),
  sendRatePerSec: PresetNumber.optional(),
  baseLatencyMs: PresetNumber.optional(),
});
export type SinkPreset = z.infer<typeof SinkPreset>;

export const PatternCard = z.strictObject({
  cardId: z.string().min(1),
  kind: z.literal('pattern'),
  title: z.string(),
  aliases: ConceptAliases,
  problem: z.string(),
  triggers: z.strictObject({
    traits: z.array(TraitId).optional(),
    metrics: z.array(z.string()).optional(),
  }),
  fragmentDsl: z.string(),
  engineEffect: z.string(),
  companions: z.array(z.string()),
  tradeOffs: z.array(z.string()),
  antiPatterns: z.array(z.string()),
  facts: z.array(Fact),
  /** Expanded by code only. Edge keys are '<sourceRole>-><targetRole>'; sink keys are roles. */
  defaults: z.strictObject({
    edgeClassMap: z.record(z.string(), ClassMapPreset).optional(),
    batchUnit: z.record(z.string(), z.enum(['record', 'file'])).optional(),
    policies: z.record(z.string(), NodePolicies).optional(),
    edges: z.record(z.string(), EdgePreset).optional(),
    sinks: z.record(z.string(), SinkPreset).optional(),
  }),
  requiredInputs: z.array(PatternInput),
  /** [GD] component-card facts the fragment depends on; [] if none. */
  requiredFactIds: z.array(z.string()),
  bookRefs: z.array(BookRef).optional(),
  ...CardStewardship,
});
export type PatternCard = z.infer<typeof PatternCard>;

export const Card = z.discriminatedUnion('kind', [ComponentCard, PatternCard]);
export type Card = z.infer<typeof Card>;

export const TraitRule = z.strictObject({
  ruleId: z.string().min(1),
  /** A conjunction: every listed trait must be active. */
  when: z.array(TraitId),
  level: z.enum(['MUST', 'SHOULD', 'MUST_NOT']),
  then: z.string(),
  predicateId: z.string().min(1),
  /** May be empty only when an engine check satisfies the rule (TR-10). */
  patternIds: z.array(z.string()),
  factIds: FactIds,
});
export type TraitRule = z.infer<typeof TraitRule>;

export const Capability = z.strictObject({
  id: CapabilityId,
  label: z.string(),
  predicateId: z.string().min(1),
  description: z.string(),
  ruleIds: z.array(z.string()),
  /** At least one pattern that provides it (A§10.4.3 rule 5). */
  patternIds: z.tuple([z.string().min(1)], z.string().min(1)),
});
export type Capability = z.infer<typeof Capability>;

export const DimensionSet = z.strictObject({
  comparison: z.string(),
  dimensions: z.array(z.string()),
});
export type DimensionSet = z.infer<typeof DimensionSet>;

export const DomainProfile = z.strictObject({
  domain: DomainId,
  workload: Workload.partial(),
  peak: Workload.shape.peak,
  constraints: Constraints.pick({ maxLatencyMs: true, feasibilityMode: true }).partial(),
  traits: z.array(TraitId),
});
export type DomainProfile = z.infer<typeof DomainProfile>;

export const ReferenceSystem = z.strictObject({
  id: z.string().min(1),
  title: z.string(),
  domain: DomainId,
  traits: z.array(TraitId),
  scaleBand: z.enum(['S', 'M', 'L']),
  dsl: z.string(),
  rationale: z.string(),
  expectedInsights: z.array(z.string()),
});
export type ReferenceSystem = z.infer<typeof ReferenceSystem>;

/** Output of evaluatePredicate() (packages/knowledge/src/predicates). */
export const PredicateOutcome = z.strictObject({
  predicateId: z.string().min(1),
  status: z.enum(['pass', 'fail', 'not_applicable']),
  evidence: z.strictObject({
    nodeIds: z.array(z.string()),
    edgeIds: z.array(z.string()),
    pointers: z.array(JsonPointer),
  }),
  reason: z.string().optional(),
});
export type PredicateOutcome = z.infer<typeof PredicateOutcome>;

/** One of the 31 rules of A§10.4.6, 'REL-01' … 'OPS-01'. */
export const ChecklistRule = z.strictObject({
  ruleId: z.string().min(1),
  category: z.enum(['REL', 'SCL', 'PERF', 'COST', 'SEC', 'DATA', 'TEN', 'OPS']),
  priority: z.enum(['P0', 'P1']),
  predicateId: z.string().min(1),
  condition: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  escalate: z.strictObject({ to: z.literal('error'), whenTraits: z.array(TraitId) }).optional(),
  /** Shown with each finding (D-23). */
  thresholds: z.record(z.string(), z.number()).optional(),
  fix: z.strictObject({ moveId: MoveId.optional(), text: z.string() }),
  factIds: z.array(z.string()),
});
export type ChecklistRule = z.infer<typeof ChecklistRule>;

/** A§10.4.7, reviewer only. */
export const JudgementItem = z.strictObject({
  id: z.enum(['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8']),
  question: z.string(),
});
export type JudgementItem = z.infer<typeof JudgementItem>;

const KnowledgeFields = z.strictObject({
  version: z.string().min(1),
  digest: Sha256Hex,
  cards: z.array(Card),
  traits: z.array(z.strictObject({ id: TraitId, definition: z.string() })),
  rules: z.array(TraitRule),
  capabilities: z.array(Capability),
  dimensionSets: z.array(DimensionSet),
  profiles: z.array(DomainProfile),
  referenceSystems: z.array(ReferenceSystem),
  checklist: z.array(ChecklistRule),
  judgement: z.array(JudgementItem),
});

/** The reviewed bundle. A card's alias never equals another card's ID, so the concept catalog stays unambiguous. */
export const Knowledge = KnowledgeFields.superRefine((knowledge, ctx) => {
  knowledge.cards.forEach((card, cardIndex) => {
    card.aliases.forEach((alias, aliasIndex) => {
      if (knowledge.cards.some((other) => other !== card && other.cardId === alias)) {
        ctx.addIssue({
          code: 'custom',
          message: `Alias "${alias}" is another card's ID`,
          path: ['cards', cardIndex, 'aliases', aliasIndex],
        });
      }
    });
  });
});
export type Knowledge = z.infer<typeof Knowledge>;

/** §7 [GD] What G4, G5 and policyFor() read; shipped to the preview worker. */
export const KnowledgeSubset = KnowledgeFields.pick({
  digest: true,
  traits: true,
  rules: true,
  capabilities: true,
  checklist: true,
});
export type KnowledgeSubset = z.infer<typeof KnowledgeSubset>;

/** [A§11.1] */
export const RetrievalRequest = z.strictObject({
  task: TaskId,
  traits: z.array(TraitId),
  capabilities: z.array(CapabilityId),
  domain: DomainId,
  scaleBand: z.string(),
  variants: z.array(VariantId),
  dimensions: z.array(z.string()),
  /** [GD] Concept questions only: the validated `getCards` IDs; empty otherwise. */
  cardIds: z.array(z.string()),
});
export type RetrievalRequest = z.infer<typeof RetrievalRequest>;

/** [GD] What the `advisor_plan` model chooses from: every approved card once, sorted by ID. */
export const ConceptCatalogEntry = z.strictObject({
  cardId: z.string().min(1),
  kind: z.enum(['component', 'pattern']),
  title: z.string(),
  aliases: ConceptAliases,
});
export type ConceptCatalogEntry = z.infer<typeof ConceptCatalogEntry>;

/** [GD] */
export const RetrievalManifest = z.strictObject({
  task: TaskId,
  knowledgeDigest: Sha256Hex,
  /** The pattern and concept cards selected (A§10.4.2 rule 3). */
  cardIds: z.array(z.string()),
  factIds: z.array(z.string()),
  exampleIds: z.array(z.string()),
  scores: z.record(z.string(), z.number()),
  filtered: z.array(z.strictObject({ id: z.string(), reason: z.string() })),
  gaps: z.array(z.string()),
});
export type RetrievalManifest = z.infer<typeof RetrievalManifest>;

export const KnowledgeContext = z.strictObject({
  facts: z.array(Fact),
  patterns: z.array(PatternCard),
  rules: z.array(TraitRule),
  examples: z.array(ReferenceSystem),
  manifest: RetrievalManifest,
});
export type KnowledgeContext = z.infer<typeof KnowledgeContext>;
