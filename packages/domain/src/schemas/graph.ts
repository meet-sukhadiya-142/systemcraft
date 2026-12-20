import { z } from 'zod';
import { EdgeId, NodeId } from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { Label } from '../text.js';

// CONTRACTS §3.1 [A§11.1] graph document, plus the [GD] identifiers A§11.1 leaves abstract.
//
// The schema checks structure only: types, literals, unknown keys, slugs, unique IDs, graph size and labels. A
// failure makes the document malformed (422, never stored). Range rules (V1–V11: workload, constraints, edge
// routing, config, catalog membership) make a document invalid but storable, so the engine reports them as
// issues; their limits are exported below as DOC_LIMITS.

export const MOVE_IDS = [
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
] as const;
export const MoveId = z.enum(MOVE_IDS);
export type MoveId = z.infer<typeof MoveId>;

/** Family, e.g. 'rdbms', 'nosql', 'queue', 'apiGateway' (catalog enum, A§5.14). */
export const ComponentTypeId = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]*$/, 'Expected a component family');
export type ComponentTypeId = z.infer<typeof ComponentTypeId>;

const VARIANT_SEGMENT = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
/** '<family>.<variant>', e.g. 'rdbms.postgres'. Catalog membership (V1/V10) is checked by the engine. */
export const VariantId = z.templateLiteral([VARIANT_SEGMENT, '.', VARIANT_SEGMENT]);
export type VariantId = z.infer<typeof VariantId>;
export const VARIANT_ID_PATTERN = /^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/;

/** Opaque catalog tier ID, never matched against the VariantId pattern ('vm.m7g.large' has two dots). */
export const TierId = z.string().min(1);
export type TierId = z.infer<typeof TierId>;

export const ReadWrite = z.enum(['read', 'write']);
export type ReadWrite = z.infer<typeof ReadWrite>;

export const NodePolicies = z.strictObject({
  syncCalls: z.enum(['parallel', 'sequential']).optional(),
  timeoutMs: z.number().optional(),
  retries: z.strictObject({ max: z.number(), backoff: z.boolean() }).optional(),
  circuitBreaker: z.boolean().optional(),
  idempotent: z.boolean().optional(),
  autoscaling: z.strictObject({ min: z.number(), max: z.number(), target: z.number() }).optional(),
});
export type NodePolicies = z.infer<typeof NodePolicies>;

export const NodeSpec = z.strictObject({
  id: NodeId,
  type: ComponentTypeId,
  variant: VariantId,
  label: Label,
  tier: TierId.optional(),
  /** Validated by the variant's config schema in the engine (E_CONFIG_RANGE with a field pointer). */
  config: z.record(z.string(), z.unknown()),
  policies: NodePolicies.optional(),
});
export type NodeSpec = z.infer<typeof NodeSpec>;

export const EdgeSpec = z.strictObject({
  id: EdgeId,
  source: NodeId,
  target: NodeId,
  mode: z.enum(['sync', 'async']),
  carries: z.enum(['auto', 'reads', 'writes', 'both']),
  routing: z
    .strictObject({
      read: z.enum(['split', 'fanout']).optional(),
      write: z.enum(['split', 'fanout']).optional(),
    })
    .optional(),
  weight: z.number().optional(),
  share: z.strictObject({ read: z.number().optional(), write: z.number().optional() }).optional(),
  callsPerRequest: z.number().optional(),
  batchUnit: z.enum(['record', 'file']).optional(),
  classMap: z.partialRecord(ReadWrite, z.partialRecord(ReadWrite, z.number())).optional(),
  retry: z.strictObject({ maxRetries: z.number(), failureRate: z.number() }).optional(),
  hopLatencyMs: z.number().optional(),
  payloadKB: z.number().optional(),
});
export type EdgeSpec = z.infer<typeof EdgeSpec>;

export const Workload = z.strictObject({
  rps: z.number(),
  readShare: z.number(),
  payloadKB: z.number(),
  peak: z
    .strictObject({ multiplier: z.number(), durationSec: z.number(), perMonth: z.number() })
    .optional(),
  asyncTargetSec: z.number().optional(),
  /** Separate what-if only. */
  allowShedding: z.boolean().optional(),
  batch: z
    .strictObject({
      records: z.number(),
      windowSec: z.number(),
      runsPerMonth: z.number(),
      recordsPerFile: z.number().optional(),
    })
    .optional(),
  /** P1. */
  tenants: z.strictObject({ count: z.number(), topTenantShare: z.number() }).optional(),
});
export type Workload = z.infer<typeof Workload>;

export const Constraints = z.strictObject({
  monthlyBudgetUsd: z.number(),
  maxLatencyMs: z.number(),
  feasibilityMode: z.enum(['no_critical', 'healthy_only']),
});
export type Constraints = z.infer<typeof Constraints>;

export const Settings = z.strictObject({
  provider: z.literal('aws'),
  region: z.literal('us-east-1'),
  /** Must be present in the image (E_BUNDLE_MISSING, checked by the server). */
  pricingSnapshotId: z.string().min(1),
  availabilityZones: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  freeTier: z.boolean(),
  purchaseOption: z.literal('onDemand'),
});
export type Settings = z.infer<typeof Settings>;

/** P1 UI only, excluded from inputHash. */
export const GroupSpec = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(['subsystem', 'az']),
  label: Label,
  nodeIds: z.array(NodeId),
});
export type GroupSpec = z.infer<typeof GroupSpec>;

export const MAX_NODES = 100;
export const MAX_EDGES = 300;
// Runs even when elements fail, so an oversized graph always carries an E_GRAPH_TOO_LARGE issue; appErrorFromZod then
// reports 413 unless a malformed element (E_VALIDATION) takes precedence (§5.5).
const GRAPH_SIZE_CHECK = {
  params: { appCode: 'E_GRAPH_TOO_LARGE' },
  when: (payload: { value: unknown }) => Array.isArray(payload.value),
} as const;

/** Range limits of the §3.1 validation table, reported by the engine (V8, V9, V1) as issues. */
export const DOC_LIMITS = {
  workload: {
    rpsMax: 10_000_000,
    payloadKBMax: 10_240,
    secondsPerMonth: 2_628_000,
  },
  edge: {
    maxRetriesMax: 10,
    callsPerRequestMax: 100,
  },
} as const;

function duplicateIdIssues(
  items: readonly { id: string }[],
  collection: 'nodes' | 'edges' | 'groups',
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate ID '${item.id}'`,
        path: [collection, index, 'id'],
      });
    }
    seen.add(item.id);
  });
}

export const ArchitectureDoc = z
  .strictObject({
    schemaVersion: z.literal('1.0'),
    id: z.string().min(1),
    name: Label,
    nodes: z.array(NodeSpec).refine((nodes) => nodes.length <= MAX_NODES, {
      message: `At most ${MAX_NODES} nodes`,
      ...GRAPH_SIZE_CHECK,
    }),
    edges: z.array(EdgeSpec).refine((edges) => edges.length <= MAX_EDGES, {
      message: `At most ${MAX_EDGES} edges`,
      ...GRAPH_SIZE_CHECK,
    }),
    groups: z.array(GroupSpec).optional(),
    workload: Workload,
    constraints: Constraints,
    settings: Settings,
    /** UI metadata: excluded from inputHash and resultHash; included in docHash. */
    layout: z.record(z.string(), z.strictObject({ x: z.number(), y: z.number() })),
  })
  .superRefine((doc, ctx) => {
    duplicateIdIssues(doc.nodes, 'nodes', ctx);
    duplicateIdIssues(doc.edges, 'edges', ctx);
    duplicateIdIssues(doc.groups ?? [], 'groups', ctx);
  });
export type ArchitectureDoc = z.infer<typeof ArchitectureDoc>;

// §3.4 [A§9] scenario specs live here because EngineInput (§3.1) carries one.

/** §3.4: surge multipliers are 1–20 (1, 3 and 5 are the chips); a 1× request basis omits the surge instead. */
export const SURGE_MULTIPLIER_MAX = 20;

export const SurgeSpec = z
  .strictObject({
    kind: z.literal('surge'),
    multiplier: z.number().gte(1).lte(SURGE_MULTIPLIER_MAX),
    mode: z.enum(['sustained', 'burst']),
    /** > 0, burst only; absent = the peak duration if set, else 900 s [A]. */
    durationSec: z.number().positive().optional(),
  })
  .refine((spec) => spec.mode === 'burst' || spec.durationSec === undefined, {
    message: 'durationSec is set only for a burst surge',
    path: ['durationSec'],
  });
export type SurgeSpec = z.infer<typeof SurgeSpec>;

/** A node swaps to a variant; an edge swaps to a queue + worker. 'queueWorker' is never a node variant. */
export const NodeSwapTarget = z.strictObject({ nodeId: NodeId, target: VariantId });
export const EdgeSwapTarget = z.strictObject({ edgeId: EdgeId, target: z.literal('queueWorker') });
export const SwapTarget = z.union([NodeSwapTarget, EdgeSwapTarget]);
export type SwapTarget = z.infer<typeof SwapTarget>;

export const WhatIfPatch = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.enum(['replicas_minus_one', 'cold_cache', 'primary_failure', 'dependency_slowdown']),
    nodeId: NodeId,
  }),
  z.strictObject({ op: z.literal('az_loss') }),
]);
export type WhatIfPatch = z.infer<typeof WhatIfPatch>;

export const ScalingSpec = z.strictObject({ kind: z.literal('scaling'), nodeId: NodeId });
export const SwapSpec = z.union([
  NodeSwapTarget.extend({ kind: z.literal('swap') }),
  EdgeSwapTarget.extend({ kind: z.literal('swap') }),
]);
export const WhatIfSpec = z.strictObject({
  kind: z.literal('whatif'),
  patch: WhatIfPatch,
  surge: SurgeSpec.optional(),
});
export const ScenarioSpec = z.union([SurgeSpec, ScalingSpec, SwapSpec, WhatIfSpec]);
export type ScenarioSpec = z.infer<typeof ScenarioSpec>;

/**
 * The scenarios evaluate() applies: a surge, or a what-if with an optional surge. Scaling and swaps are document
 * patches made by packages/scenarios before evaluation, so they never reach the engine (A§8.1 errata 2026-12-21).
 */
export const EngineScenario = z.discriminatedUnion('kind', [SurgeSpec, WhatIfSpec]);
export type EngineScenario = z.infer<typeof EngineScenario>;

/** A§8.1. */
export const EngineInput = z.strictObject({
  doc: ArchitectureDoc,
  scenario: EngineScenario.optional(),
});
export type EngineInput = z.infer<typeof EngineInput>;

/** Where each workload or constraint value came from (A§10.5 "Assumed" chips); excluded from the input hash. */
export const InputOrigin = z.enum(['user', 'assumed', 'profile_default', 'draft', 'sample']);
export type InputOrigin = z.infer<typeof InputOrigin>;
/** Key = JSON Pointer into the doc, e.g. '/workload/payloadKB'. */
export const InputOrigins = z.record(JsonPointer, InputOrigin);
export type InputOrigins = z.infer<typeof InputOrigins>;
