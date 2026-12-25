import { z } from 'zod';
import { moveIdSchema, tierIdSchema, variantIdSchema } from './graph.js';

// CONTRACTS §3.2 catalog, pricing and bundles. Non-empty lists use z.tuple([T], T), never .nonempty().

export const nodeRoleSchema = z.enum([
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
export type NodeRole = z.infer<typeof nodeRoleSchema>;

export const archetypeSchema = z.enum([
  'source',
  'source.schedule',
  'source.batch',
  'router.quota',
  'router.elastic',
  'router.fanout',
  'router.pool',
  'router.dns',
  'router.connections',
  'limiter',
  'filter',
  'cache.edge',
  'cache.distributed',
  'cache.local',
  'pool.instances',
  'pool.concurrency',
  'pool.partitioned',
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
export type Archetype = z.infer<typeof archetypeSchema>;

export const sourceTypeSchema = z.enum([
  'official_quota',
  'official_spec',
  'official_pricing_definition',
  'derived_formula',
  'benchmark_assumption',
  'organiser_assumption',
  'user_input',
]);
export type SourceType = z.infer<typeof sourceTypeSchema>;

export const deploymentDefSchema = z.strictObject({
  deployment: z.string(),
  priceSelector: z.string(),
  physicalInstancesPerNode: z.number(),
  readableInstancesPerNode: z.number(),
  writeLatencyExtraMs: z.number(),
  billingFactor: z.strictObject({
    instance: z.number(),
    storage: z.number(),
    rationale: z.string(),
  }),
});
export type DeploymentDef = z.infer<typeof deploymentDefSchema>;

export const meterDefSchema = z.strictObject({
  meterId: z.string(),
  priceIds: z.array(z.string()),
  quantityFormulaId: z.string(),
});
export type MeterDef = z.infer<typeof meterDefSchema>;

export const variantDefSchema = z
  .strictObject({
    id: variantIdSchema,
    family: z.string(),
    label: z.string(),
    provider: z.literal('aws'),
    capabilityLevel: z.enum(['CL0', 'CL1', 'CL2', 'CL3']),
    priority: z.enum(['P0', 'P0-lite', 'P1', 'P2']),
    archetype: archetypeSchema,
    role: nodeRoleSchema,
    elasticity: z.enum(['fixed', 'autoscaled', 'per-request']),
    durability: z.enum(['system_of_record', 'durable_buffer', 'ephemeral']),
    configSchema: z.record(z.string(), z.unknown()),
    defaults: z.record(z.string(), z.unknown()),
    defaultTier: tierIdSchema.optional(),
    features: z.array(z.string()),
    limits: z.strictObject({
      maxPayloadKB: z.number().optional(),
      maxItemKB: z.number().optional(),
      maxDurationMs: z.number().optional(),
      /** Largest response a call can return (Lambda streamed response 200 MB). */
      maxResponseKB: z.number().optional(),
      /** Largest message or event (WebSocket 128 KB, SNS 1 MiB, PutEvents 1 MB). */
      maxMessageKB: z.number().optional(),
      /** Largest WebSocket frame; larger messages are split (API Gateway 32 KB). */
      maxFrameKB: z.number().optional(),
      /** Largest stream record (Kinesis 10 MiB). */
      maxRecordKB: z.number().optional(),
      /** Longest connection before the service closes it (API Gateway WebSocket 2 h). */
      maxConnectionMs: z.number().optional(),
      /** Idle time after which a connection closes (API Gateway WebSocket 10 min). */
      idleTimeoutMs: z.number().optional(),
      /** Nodes one cluster may hold, primaries and replicas together (ElastiCache 90). */
      maxNodesPerCluster: z.number().optional(),
    }),
    latency: z.strictObject({
      lfMs: z.number(),
      model: z.enum(['mmc', 'delay']),
      lfWriteExtraMs: z.number().optional(),
    }),
    meters: z.array(meterDefSchema),
    costExclusions: z.array(z.strictObject({ meterId: z.string(), reason: z.string() })),
    deployments: z.array(deploymentDefSchema).optional(),
    /**
     * Figures AWS does not publish for this variant (D-47): until the team records a labelled benchmark for
     * each, the variant is unselectable and the engine refuses it rather than assume a value.
     */
    pendingBenchmarks: z.array(z.enum(['throughput', 'latency'])).optional(),
    cardId: z.string(),
  })
  .meta({ id: 'VariantDef' });
export type VariantDef = z.infer<typeof variantDefSchema>;

export const tierDefSchema = z
  .strictObject({
    id: tierIdSchema,
    variant: variantIdSchema,
    vcpu: z.number().optional(),
    memoryGB: z.number().optional(),
    networkGbps: z.number().optional(),
    baselineShare: z.number().optional(),
    priceIds: z.array(z.string()),
  })
  .meta({ id: 'TierDef' });
export type TierDef = z.infer<typeof tierDefSchema>;

export const capacityEntrySchema = z
  .strictObject({
    variant: variantIdSchema,
    tier: tierIdSchema.optional(),
    dimension: z.string(),
    value: z.number().optional(),
    formulaId: z.string().optional(),
    unit: z.string(),
    scope: z.enum(['instance', 'shard', 'partition', 'table', 'account', 'region', 'prefix']),
    /** Entries with the same pool share one account quota across variants (API Gateway HTTP, REST and WebSocket). */
    quotaPool: z.string().optional(),
    sourceType: sourceTypeSchema,
    sourceUrl: z.string().optional(),
    rationale: z.string().optional(),
    retrievedAt: z.string(),
  })
  .meta({ id: 'CapacityEntry' });
export type CapacityEntry = z.infer<typeof capacityEntrySchema>;

export const latencyEntrySchema = z
  .strictObject({
    variant: variantIdSchema,
    tier: tierIdSchema.optional(),
    lfMs: z.number(),
    lfWriteExtraMs: z.number().optional(),
    model: z.enum(['mmc', 'delay']),
    baseMs: z.number().optional(),
    serviceFrom: z.string().optional(),
    sourceType: sourceTypeSchema,
    sourceUrl: z.string().optional(),
    rationale: z.string().optional(),
    retrievedAt: z.string(),
  })
  .meta({ id: 'LatencyEntry' });
export type LatencyEntry = z.infer<typeof latencyEntrySchema>;

export const unitBasisSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('resourceMonth') }),
  z.strictObject({ kind: z.literal('resourceHour') }),
  z.strictObject({ kind: z.literal('gbMonth') }),
  z.strictObject({ kind: z.literal('gb') }),
  z.strictObject({
    kind: z.literal('perCount'),
    size: z.union([z.literal(1), z.literal(1000), z.literal(10000), z.literal(1000000)]),
  }),
]);
export type UnitBasis = z.infer<typeof unitBasisSchema>;

export const DECIMAL_PATTERN = /^\d+(\.\d+)?$/;
export const priceTierSchema = z.strictObject({
  from: z.number().min(0),
  unitPriceUsd: z.string().regex(DECIMAL_PATTERN),
});
export type PriceTier = z.infer<typeof priceTierSchema>;

const priceEntryBase = {
  priceId: z.string(),
  unit: z.string(),
  basis: unitBasisSchema,
  pricingModel: z.literal('OnDemand'),
  tiers: z.tuple([priceTierSchema], priceTierSchema),
  sourceUrl: z.url(),
};

export const priceEntrySchema = z
  .discriminatedUnion('origin', [
    z.strictObject({
      ...priceEntryBase,
      origin: z.literal('organiser_chart'),
      chartIds: z.tuple([z.string()], z.string()),
    }),
    z.strictObject({
      ...priceEntryBase,
      origin: z.literal('aws_reference'),
      sku: z.string(),
      offerCode: z.string(),
      offerVersion: z.string(),
      gap: z.string(),
    }),
  ])
  .meta({ id: 'PriceEntry' });
export type PriceEntry = z.infer<typeof priceEntrySchema>;

export const pricingSnapshotSchema = z
  .strictObject({
    snapshotId: z.string(),
    provider: z.literal('aws'),
    region: z.literal('us-east-1'),
    currency: z.literal('USD'),
    retrievedAt: z.string(),
    effectiveDate: z.string(),
    sources: z.array(
      z.strictObject({
        kind: z.enum(['organiser_chart', 'aws_offer']),
        offerCode: z.string(),
        version: z.string(),
        url: z.string(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    ),
    prices: z.array(priceEntrySchema),
  })
  .meta({ id: 'PricingSnapshot' });
export type PricingSnapshot = z.infer<typeof pricingSnapshotSchema>;

export const pricedSnapshotSchema = pricingSnapshotSchema.extend({
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
export type PricedSnapshot = z.infer<typeof pricedSnapshotSchema>;

export const assumptionEntrySchema = z.strictObject({
  key: z.string(),
  value: z.unknown(),
  type: z.enum(['Assumed', 'Default', 'Benchmark assumption', 'Organiser assumption', 'Scope']),
  usedFor: z.string(),
  rationale: z.string(),
});
export type AssumptionEntry = z.infer<typeof assumptionEntrySchema>;

export const swapRuleSchema = z.strictObject({
  from: z.string(),
  to: z.string(),
  mapping: z.string(),
  blockedWhen: z.array(z.strictObject({ predicateId: z.string(), message: z.string() })),
  moveId: moveIdSchema,
});
export type SwapRule = z.infer<typeof swapRuleSchema>;

const edgeModeSchema = z.enum(['sync', 'async']);
export const edgeRuleSchema = z.strictObject({
  from: nodeRoleSchema,
  to: nodeRoleSchema,
  modes: z.tuple([edgeModeSchema], edgeModeSchema),
  fromVariants: z.array(z.string()).optional(),
  toVariants: z.array(z.string()).optional(),
  note: z.string().optional(),
});
export type EdgeRule = z.infer<typeof edgeRuleSchema>;

export const moveDefSchema = z.strictObject({
  moveId: moveIdSchema,
  precondition: z.string(),
  addresses: z.array(z.string()),
  searchedBy: z.array(z.enum(['enumerator', 'agent', 'sizer', 'checklist'])),
  inProof: z.boolean(),
  params: z.record(z.string(), z.enum(['int', 'tier', 'variant', 'bool'])),
});
export type MoveDef = z.infer<typeof moveDefSchema>;

export const familyDefSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  group: z.string(),
  order: z.number(),
});
export type FamilyDef = z.infer<typeof familyDefSchema>;

/**
 * A variant ID retired by a palette change (D-47). Engines and editors read an old document by moving its
 * nodes to `to` (family `type`) and merging `config` under the node's own values.
 */
export const variantAliasSchema = z.strictObject({
  from: variantIdSchema,
  to: variantIdSchema,
  type: z.string(),
  config: z.record(z.string(), z.unknown()).optional(),
  tier: tierIdSchema.optional(),
  reason: z.string(),
});
export type VariantAlias = z.infer<typeof variantAliasSchema>;

export const catalogBundleSchema = z
  .strictObject({
    version: z.string(),
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    families: z.array(familyDefSchema),
    variants: z.array(variantDefSchema),
    tiers: z.array(tierDefSchema),
    capacity: z.array(capacityEntrySchema),
    latency: z.array(latencyEntrySchema),
    swapMatrix: z.array(swapRuleSchema),
    moves: z.array(moveDefSchema),
    edgeRules: z.array(edgeRuleSchema),
    variantAliases: z.array(variantAliasSchema),
  })
  .meta({ id: 'CatalogBundle' });
export type CatalogBundle = z.infer<typeof catalogBundleSchema>;

export const assumptionsBundleSchema = z
  .strictObject({
    version: z.string(),
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    entries: z.array(assumptionEntrySchema),
  })
  .meta({ id: 'AssumptionsBundle' });
export type AssumptionsBundle = z.infer<typeof assumptionsBundleSchema>;

export const bundlesSchema = z.strictObject({
  catalog: catalogBundleSchema,
  pricing: pricedSnapshotSchema,
  assumptions: assumptionsBundleSchema,
});
export type Bundles = z.infer<typeof bundlesSchema>;
