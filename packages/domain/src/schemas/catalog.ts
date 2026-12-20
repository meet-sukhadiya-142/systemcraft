import { z } from 'zod';
import { Sha256Hex } from '../ids.js';
import { DateOrTimestamp, DecimalString, Elasticity, HttpUrl } from './common.js';
import { ComponentTypeId, MoveId, TierId, VariantId } from './graph.js';

// CONTRACTS §3.2 [GD] catalog, pricing and bundles.

/** Drives edge rules (COMPONENT-TAXONOMY §3). */
export const NodeRole = z.enum([
  'entry',
  'edge',
  'ingress',
  'compute',
  'orchestrator',
  'cache',
  'store',
  'buffer',
  'fanout',
  'batch',
  'sink',
]);
export type NodeRole = z.infer<typeof NodeRole>;

export const Archetype = z.enum([
  'source',
  'source.schedule',
  'source.batch',
  'router.quota',
  'router.elastic',
  'router.fanout',
  'router.pool',
  'router.dns',
  'limiter',
  'filter',
  'cache.edge',
  'cache.distributed',
  'cache.local',
  'pool.instances',
  'pool.concurrency',
  'buffer.queue',
  'buffer.stream',
  'store.primaryReplica',
  'store.requestUnits',
  'store.requestQuota',
  'sink.external',
  'sink.quota',
  'batch.window',
  'infra.network',
  'cost.only',
]);
export type Archetype = z.infer<typeof Archetype>;

/** Generated from a Zod schema by the pinned converter [GD-23]. */
export const JsonSchema = z.record(z.string(), z.unknown());
export type JsonSchema = z.infer<typeof JsonSchema>;

export const LatencyModel = z.enum(['mmc', 'delay']);
export type LatencyModel = z.infer<typeof LatencyModel>;

/**
 * Billing applies `billingFactor` to the chart lines (A§5.15: singleAz 1/1, multiAzInstance 2/2,
 * multiAzCluster 3/1); capacity uses the physical and readable counts.
 */
export const DeploymentDef = z.strictObject({
  deployment: z.string().min(1),
  priceSelector: z.string().min(1),
  physicalInstancesPerNode: z.number(),
  readableInstancesPerNode: z.number(),
  writeLatencyExtraMs: z.number(),
  billingFactor: z.strictObject({
    instance: z.number(),
    storage: z.number(),
    rationale: z.string(),
  }),
});
export type DeploymentDef = z.infer<typeof DeploymentDef>;

export const VariantDef = z.strictObject({
  id: VariantId,
  family: ComponentTypeId,
  label: z.string().min(1),
  provider: z.literal('aws'),
  capabilityLevel: z.enum(['CL0', 'CL1', 'CL2', 'CL3']),
  priority: z.enum(['P0', 'P0-lite', 'P1', 'P2']),
  archetype: Archetype,
  role: NodeRole,
  elasticity: Elasticity,
  durability: z.enum(['system_of_record', 'durable_buffer', 'ephemeral']),
  configSchema: JsonSchema,
  defaults: z.record(z.string(), z.unknown()),
  defaultTier: TierId.optional(),
  /** Capability flags, e.g. 'usagePlans', 'jwtAuthoriser', 'pathRouting'. */
  features: z.array(z.string()),
  limits: z.strictObject({
    maxPayloadKB: z.number().optional(),
    maxItemKB: z.number().optional(),
    maxDurationMs: z.number().optional(),
  }),
  latency: z.strictObject({
    lfMs: z.number(),
    model: LatencyModel,
    lfWriteExtraMs: z.number().optional(),
  }),
  /** Every billable meter of this variant. */
  meters: z.array(
    z.strictObject({
      meterId: z.string().min(1),
      priceIds: z.array(z.string()),
      quantityFormulaId: z.string().min(1),
    }),
  ),
  /** Meters deliberately not costed, shown in the cost panel (never silent). */
  costExclusions: z.array(
    z.strictObject({ meterId: z.string().min(1), reason: z.string().min(1) }),
  ),
  /** Stateful variants only. */
  deployments: z.array(DeploymentDef).optional(),
  /** The family card (§3.6) that covers this variant. */
  cardId: z.string().min(1),
  /**
   * Labelled stub data (finding 30): until an entry is delivered, `/api/catalog` serves it with `fixture: true`, and the
   * palette lets P0/P0-lite fixture entries be dragged, labelled as fixture data. `selectable` stays the derived
   * completeness flag.
   */
  fixture: z.literal(true).optional(),
});
export type VariantDef = z.infer<typeof VariantDef>;

export const TierDef = z.strictObject({
  id: TierId,
  variant: VariantId,
  vcpu: z.number().optional(),
  memoryGB: z.number().optional(),
  networkGbps: z.number().optional(),
  baselineShare: z.number().optional(),
  priceIds: z.array(z.string()),
});
export type TierDef = z.infer<typeof TierDef>;

export const SourceType = z.enum([
  'official_quota',
  'official_spec',
  'official_pricing_definition',
  'derived_formula',
  'benchmark_assumption',
  'organiser_assumption',
  'user_input',
]);
export type SourceType = z.infer<typeof SourceType>;

export const CapacityEntry = z.strictObject({
  variant: VariantId,
  tier: TierId.optional(),
  dimension: z.string().min(1),
  value: z.number().optional(),
  formulaId: z.string().optional(),
  unit: z.string(),
  scope: z.enum(['instance', 'shard', 'partition', 'table', 'account', 'region', 'prefix']),
  sourceType: SourceType,
  sourceUrl: HttpUrl.optional(),
  rationale: z.string().optional(),
  retrievedAt: DateOrTimestamp,
});
export type CapacityEntry = z.infer<typeof CapacityEntry>;

/** Lookup is (variant, tier), then variant. CI: lfMs ≥ 0; mmc → lfMs + S₀ = baseMs; delay → lfMs = baseMs. */
export const LatencyEntry = z.strictObject({
  variant: VariantId,
  tier: TierId.optional(),
  lfMs: z.number(),
  lfWriteExtraMs: z.number().optional(),
  model: LatencyModel,
  /** Chart unloaded latency L₀ (A§5.15). */
  baseMs: z.number().optional(),
  serviceFrom: z.string().optional(),
  sourceType: SourceType,
  sourceUrl: HttpUrl.optional(),
  rationale: z.string().optional(),
  retrievedAt: DateOrTimestamp,
});
export type LatencyEntry = z.infer<typeof LatencyEntry>;

/** How usage becomes the price entry's unit (A§8.9). Only resourceMonth divides hours by 730. */
export const UnitBasis = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('resourceMonth') }),
  z.strictObject({ kind: z.literal('resourceHour') }),
  z.strictObject({ kind: z.literal('gbMonth') }),
  z.strictObject({ kind: z.literal('gb') }),
  z.strictObject({
    kind: z.literal('perCount'),
    size: z.union([z.literal(1), z.literal(1000), z.literal(10000), z.literal(1000000)]),
  }),
]);
export type UnitBasis = z.infer<typeof UnitBasis>;

/** `from` is in the entry's `unit`; chart free allowances are a "0" first tier. */
export const PriceTier = z.strictObject({ from: z.number(), unitPriceUsd: DecimalString });
export type PriceTier = z.infer<typeof PriceTier>;

const PriceEntryBase = z.strictObject({
  priceId: z.string().min(1),
  unit: z.string().min(1),
  basis: UnitBasis,
  pricingModel: z.literal('OnDemand'),
  tiers: z.tuple([PriceTier], PriceTier),
  /** The official AWS pricing page, for chart rows too (R2.5). */
  sourceUrl: HttpUrl,
});

export const PriceEntry = z.discriminatedUnion('origin', [
  PriceEntryBase.extend({
    origin: z.literal('organiser_chart'),
    /** e.g. 'chart.apigw' ← ['apigw.tier1', 'apigw.tier2']. */
    chartIds: z.tuple([z.string()], z.string()),
  }),
  PriceEntryBase.extend({
    origin: z.literal('aws_reference'),
    sku: z.string().min(1),
    offerCode: z.string().min(1),
    offerVersion: z.string().min(1),
    /** The chart gap it fills, shown in the reference chart. */
    gap: z.string().min(1),
  }),
]);
export type PriceEntry = z.infer<typeof PriceEntry>;

export const PricingSnapshot = z.strictObject({
  snapshotId: z.string().min(1),
  provider: z.literal('aws'),
  region: z.literal('us-east-1'),
  currency: z.literal('USD'),
  retrievedAt: DateOrTimestamp,
  effectiveDate: DateOrTimestamp,
  sources: z.array(
    z.strictObject({
      kind: z.enum(['organiser_chart', 'aws_offer']),
      offerCode: z.string(),
      version: z.string(),
      /** organiser_chart: the repository path of the transcribed chart. */
      url: z.string().min(1),
      sha256: Sha256Hex,
    }),
  ),
  prices: z.array(PriceEntry),
});
export type PricingSnapshot = z.infer<typeof PricingSnapshot>;

export const AssumptionEntry = z.strictObject({
  key: z.string().min(1),
  value: z.unknown(),
  type: z.enum(['Assumed', 'Default', 'Benchmark assumption', 'Organiser assumption', 'Scope']),
  usedFor: z.string(),
  rationale: z.string(),
});
export type AssumptionEntry = z.infer<typeof AssumptionEntry>;

export const SwapRule = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  mapping: z.string(),
  blockedWhen: z.array(z.strictObject({ predicateId: z.string().min(1), message: z.string() })),
  moveId: MoveId,
});
export type SwapRule = z.infer<typeof SwapRule>;

export const EdgeMode = z.enum(['sync', 'async']);
export type EdgeMode = z.infer<typeof EdgeMode>;

/** Ordered list (COMPONENT-TAXONOMY §3), resolved first-match by resolveEdgeRule() in packages/catalog. */
export const EdgeRule = z.strictObject({
  from: NodeRole,
  to: NodeRole,
  /** modes[0] is the default when connecting, so the list is never empty. */
  modes: z.tuple([EdgeMode], EdgeMode),
  /** Globs on VariantId, e.g. 'objectStorage.*'. */
  fromVariants: z.array(z.string()).optional(),
  toVariants: z.array(z.string()).optional(),
  note: z.string().optional(),
});
export type EdgeRule = z.infer<typeof EdgeRule>;

export const MoveDef = z.strictObject({
  moveId: MoveId,
  precondition: z.string(),
  addresses: z.array(z.string()),
  searchedBy: z.array(z.enum(['enumerator', 'agent', 'sizer', 'checklist'])),
  inProof: z.boolean(),
  params: z.record(z.string(), z.enum(['int', 'tier', 'variant', 'bool'])),
});
export type MoveDef = z.infer<typeof MoveDef>;

/** A palette family: its label, palette group and order, inside the catalog digest. */
export const CatalogFamily = z.strictObject({
  id: ComponentTypeId,
  label: z.string().min(1),
  group: z.string().min(1),
  order: z.number().int().nonnegative(),
});
export type CatalogFamily = z.infer<typeof CatalogFamily>;

export const CatalogBundle = z.strictObject({
  version: z.string().min(1),
  digest: Sha256Hex,
  families: z.array(CatalogFamily),
  variants: z.array(VariantDef),
  tiers: z.array(TierDef),
  capacity: z.array(CapacityEntry),
  latency: z.array(LatencyEntry),
  swapMatrix: z.array(SwapRule),
  moves: z.array(MoveDef),
  edgeRules: z.array(EdgeRule),
});
export type CatalogBundle = z.infer<typeof CatalogBundle>;

export const AssumptionsBundle = z.strictObject({
  version: z.string().min(1),
  digest: Sha256Hex,
  entries: z.array(AssumptionEntry),
});
export type AssumptionsBundle = z.infer<typeof AssumptionsBundle>;

export const Bundles = z.strictObject({
  catalog: CatalogBundle,
  pricing: PricingSnapshot.extend({ digest: Sha256Hex }),
  assumptions: AssumptionsBundle,
});
export type Bundles = z.infer<typeof Bundles>;

export const BundleManifest = z.strictObject({
  engine: z.string().min(1),
  catalog: z.string().min(1),
  pricingSnapshot: z.string().min(1),
  assumptions: z.string().min(1),
  knowledge: z.string().min(1),
  prompts: z.string().min(1),
  digests: z.record(z.string(), Sha256Hex),
});
export type BundleManifest = z.infer<typeof BundleManifest>;
