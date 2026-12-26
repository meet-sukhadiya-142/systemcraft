import { z } from 'zod';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { slugSchema } from '../ids.js';
import { labelSchema } from '../text.js';

// CONTRACTS §3.1 graph document. Zod enforces the *shape* (types, unknown keys, slugs, label limits,
// graph size, unique IDs): a violation makes the document malformed (422, never stored). Value ranges
// and graph rules (V1–V11, A§8.3) are engine validation: an out-of-range document is invalid but storable.

export const MAX_NODES = 100;
export const MAX_EDGES = 300;
export const VARIANT_ID_PATTERN = /^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/;

export const moveIdSchema = z.enum([
  'add_cache',
  'add_read_replicas',
  'make_async_via_queue',
  'swap',
  'add_cdn',
  'dynamo_capacity_mode',
  'apigw_rest_to_http',
  'apigw_to_alb',
  'to_graviton',
  'enable_multi_az',
  'add_rds_proxy',
  'shard_db',
  'hot_key_sharding',
  'provisioned_concurrency',
  'queue_batching',
  'remove_optional',
  'quota_increase',
  'admission_control',
  'scale_vertical',
  'scale_horizontal',
]);
export type MoveId = z.infer<typeof moveIdSchema>;

export const variantIdSchema = z.string().regex(VARIANT_ID_PATTERN, 'Expected <family>.<variant>');
export type VariantId = z.infer<typeof variantIdSchema>;
export const componentTypeIdSchema = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
export const tierIdSchema = z.string().min(1).max(64);

const finite = z.number();

export const nodePoliciesSchema = z.strictObject({
  syncCalls: z.enum(['parallel', 'sequential']).optional(),
  timeoutMs: finite.optional(),
  retries: z.strictObject({ max: finite, backoff: z.boolean() }).optional(),
  circuitBreaker: z.boolean().optional(),
  idempotent: z.boolean().optional(),
  autoscaling: z.strictObject({ min: finite, max: finite, target: finite }).optional(),
});

/** What a component represents when the palette has none of its own for it (`stand-ins.ts`). */
export const standsForSchema = z.enum(['payment', 'third_party', 'schedule', 'workflow']);
export type StandsFor = z.infer<typeof standsForSchema>;

export const nodeSpecSchema = z
  .strictObject({
    id: slugSchema,
    type: componentTypeIdSchema,
    variant: variantIdSchema,
    label: labelSchema,
    tier: tierIdSchema.optional(),
    config: z.record(z.string(), z.unknown()),
    policies: nodePoliciesSchema.optional(),
    standsFor: standsForSchema.optional(),
  })
  .meta({ id: 'NodeSpec' });
export type NodeSpec = z.infer<typeof nodeSpecSchema>;

const classes = z.enum(['read', 'write']);
export type TrafficClass = z.infer<typeof classes>;

export const edgeSpecSchema = z
  .strictObject({
    id: slugSchema,
    source: slugSchema,
    target: slugSchema,
    mode: z.enum(['sync', 'async']),
    carries: z.enum(['auto', 'reads', 'writes', 'both']),
    routing: z
      .strictObject({
        read: z.enum(['split', 'fanout']).optional(),
        write: z.enum(['split', 'fanout']).optional(),
      })
      .optional(),
    weight: finite.optional(),
    share: z.strictObject({ read: finite.optional(), write: finite.optional() }).optional(),
    callsPerRequest: finite.optional(),
    batchUnit: z.enum(['record', 'file']).optional(),
    /** Into object storage: how many items the caller collects into one file; 1 when each is a file of its own. */
    itemsPerFile: finite.optional(),
    classMap: z.partialRecord(classes, z.partialRecord(classes, finite)).optional(),
    retry: z.strictObject({ maxRetries: finite, failureRate: finite }).optional(),
    hopLatencyMs: finite.optional(),
    payloadKB: finite.optional(),
  })
  .meta({ id: 'EdgeSpec' });
export type EdgeSpec = z.infer<typeof edgeSpecSchema>;
export type EdgeMode = EdgeSpec['mode'];

export const workloadSchema = z
  .strictObject({
    rps: finite,
    readShare: finite,
    payloadKB: finite,
    peak: z.strictObject({ multiplier: finite, durationSec: finite, perMonth: finite }).optional(),
    asyncTargetSec: finite.optional(),
    allowShedding: z.boolean().optional(),
    batch: z
      .strictObject({
        records: finite,
        windowSec: finite,
        runsPerMonth: finite,
        recordsPerFile: finite.optional(),
      })
      .optional(),
    tenants: z.strictObject({ count: finite, topTenantShare: finite }).optional(),
  })
  .meta({ id: 'Workload' });
export type Workload = z.infer<typeof workloadSchema>;

export const constraintsSchema = z
  .strictObject({
    monthlyBudgetUsd: finite,
    maxLatencyMs: finite,
    feasibilityMode: z.enum(['no_critical', 'healthy_only']),
  })
  .meta({ id: 'Constraints' });
export type Constraints = z.infer<typeof constraintsSchema>;

export const settingsSchema = z
  .strictObject({
    provider: z.literal('aws'),
    region: z.literal('us-east-1'),
    pricingSnapshotId: z.string().min(1).max(64),
    availabilityZones: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    freeTier: z.boolean(),
    purchaseOption: z.literal('onDemand'),
  })
  .meta({ id: 'Settings' });
export type Settings = z.infer<typeof settingsSchema>;

export const groupSpecSchema = z.strictObject({
  id: slugSchema,
  kind: z.enum(['subsystem', 'region', 'az', 'vpc', 'cell']),
  label: labelSchema,
  /** A region frame's AWS Region; edges that leave it bill inter-Region transfer (D-47). */
  regionCode: z.enum(['us-east-1', 'us-east-2', 'us-west-2', 'eu-west-1']).optional(),
  nodeIds: z.array(slugSchema),
});
export type GroupSpec = z.infer<typeof groupSpecSchema>;

export const positionSchema = z.strictObject({ x: finite, y: finite });

const tooLarge = (what: string, max: number) => ({
  message: `At most ${max} ${what}`,
  params: { [ISSUE_CODE_PARAM]: 'E_GRAPH_TOO_LARGE', max },
});

const duplicates = (ids: readonly string[]) => ids.filter((id, index) => ids.indexOf(id) !== index);

export const architectureDocSchema = z
  .strictObject({
    schemaVersion: z.literal('1.0'),
    id: z.string().min(1).max(64),
    name: labelSchema,
    nodes: z
      .array(nodeSpecSchema)
      .refine((list) => list.length <= MAX_NODES, tooLarge('nodes', MAX_NODES)),
    edges: z
      .array(edgeSpecSchema)
      .refine((list) => list.length <= MAX_EDGES, tooLarge('edges', MAX_EDGES)),
    groups: z.array(groupSpecSchema).optional(),
    workload: workloadSchema,
    constraints: constraintsSchema,
    settings: settingsSchema,
    layout: z.record(z.string(), positionSchema),
  })
  .superRefine((doc, ctx) => {
    for (const id of duplicates(doc.nodes.map((node) => node.id))) {
      ctx.addIssue({ code: 'custom', message: `Duplicate node ID "${id}"`, path: ['nodes'] });
    }
    for (const id of duplicates(doc.edges.map((edge) => edge.id))) {
      ctx.addIssue({ code: 'custom', message: `Duplicate edge ID "${id}"`, path: ['edges'] });
    }
  })
  .meta({ id: 'ArchitectureDoc' });
export type ArchitectureDoc = z.infer<typeof architectureDocSchema>;

export const inputOriginSchema = z.enum(['user', 'assumed', 'profile_default', 'draft', 'sample']);
export type InputOrigin = z.infer<typeof inputOriginSchema>;
export const inputOriginsSchema = z
  .record(z.string(), inputOriginSchema)
  .meta({ id: 'InputOrigins' });
export type InputOrigins = z.infer<typeof inputOriginsSchema>;

// A§9 ScenarioSpec, carried by EngineInput (module 12 builds the scenarios; the engine only hashes it).
export const surgeSpecSchema = z.strictObject({
  kind: z.literal('surge'),
  multiplier: finite,
  mode: z.enum(['sustained', 'burst']),
  durationSec: finite.optional(),
});
export type SurgeSpec = z.infer<typeof surgeSpecSchema>;

const nodeSwapFields = { nodeId: slugSchema, target: variantIdSchema };
const edgeSwapFields = { edgeId: slugSchema, target: z.literal('queueWorker') };
export const swapTargetSchema = z
  .union([z.strictObject(nodeSwapFields), z.strictObject(edgeSwapFields)])
  .meta({ id: 'SwapTarget' });
export type SwapTarget = z.infer<typeof swapTargetSchema>;

export const whatIfPatchSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.enum(['replicas_minus_one', 'cold_cache', 'primary_failure', 'dependency_slowdown']),
    nodeId: slugSchema,
  }),
  z.strictObject({ op: z.literal('az_loss') }),
]);
export type WhatIfPatch = z.infer<typeof whatIfPatchSchema>;

const swapKind = z.literal('swap');
export const scenarioSpecSchema = z.union([
  surgeSpecSchema,
  z.strictObject({ kind: z.literal('scaling'), nodeId: slugSchema }),
  z.strictObject({ kind: swapKind, ...nodeSwapFields }),
  z.strictObject({ kind: swapKind, ...edgeSwapFields }),
  z.strictObject({
    kind: z.literal('whatif'),
    patch: whatIfPatchSchema,
    surge: surgeSpecSchema.optional(),
  }),
]);
export type ScenarioSpec = z.infer<typeof scenarioSpecSchema>;

export const engineInputSchema = z.strictObject({
  doc: architectureDocSchema,
  scenario: scenarioSpecSchema.optional(),
});
export type EngineInput = z.infer<typeof engineInputSchema>;

export const exportVersionsSchema = z.strictObject({
  engine: z.string(),
  catalog: z.string(),
  pricingSnapshot: z.string(),
  assumptions: z.string(),
  knowledge: z.string(),
});
