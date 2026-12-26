import { z } from 'zod';
import { constraintsSchema, engineInputSchema, settingsSchema, workloadSchema } from './graph.js';

// CONTRACTS §3.3 engine results.

export const regimeSchema = z.enum(['baseline', 'peak', 'surge', 'recovery']);
export type Regime = z.infer<typeof regimeSchema>;

export const ceilingSchema = z.union([z.number(), z.literal('unbounded'), z.literal('unresolved')]);
export type Ceiling = z.infer<typeof ceilingSchema>;

const unstable = z.union([z.number(), z.literal('unstable')]);
const unbounded = z.union([z.number(), z.literal('unbounded')]);

export const issueSchema = z
  .strictObject({
    code: z.string(),
    severity: z.enum(['error', 'warning', 'info']),
    message: z.string(),
    ruleId: z.string().optional(),
    nodeId: z.string().optional(),
    edgeId: z.string().optional(),
    field: z.string().optional(),
    hint: z.string().optional(),
  })
  .meta({ id: 'Issue' });
export type Issue = z.infer<typeof issueSchema>;

export const healthSchema = z.enum(['idle', 'healthy', 'warning', 'critical', 'elastic']);
export type Health = z.infer<typeof healthSchema>;

export const nodeMetricsSchema = z
  .strictObject({
    offered: z.strictObject({
      readRps: z.number(),
      writeRps: z.number(),
      opsPerSec: z.number().optional(),
      bytesPerSec: z.number(),
    }),
    capacity: z.record(z.string(), z.number()),
    utilisation: z.record(z.string(), unbounded),
    rho: z.union([z.number(), z.literal('unbounded'), z.literal('not_applicable')]),
    binding: z.string().optional(),
    health: healthSchema,
    model: z.enum(['mmc', 'delay']),
    servers: z.number().optional(),
    serviceMs: z.number().optional(),
    waitMs: z.number().optional(),
    latencyMs: z.strictObject({ read: unstable.optional(), write: unstable.optional() }),
    effectiveReplicas: z.number().optional(),
    ceilingEntryRps: ceilingSchema,
  })
  .meta({ id: 'NodeMetrics' });
export type NodeMetrics = z.infer<typeof nodeMetricsSchema>;

export const queueMetricsSchema = z.strictObject({
  arrivalMps: z.number(),
  drainRateMps: z.number(),
  steadyUtilisation: unbounded,
  peakBacklog: z.number(),
  endBacklog: z.number(),
  departures: z.number(),
  drainSec: unbounded,
  maxAgeSec: unbounded,
  ageUtilisation: unbounded,
  retentionOk: z.boolean(),
  /** A stream with several readers: each at its own pace, by the component that reads. The rest is the last of them. */
  readers: z
    .record(
      z.string(),
      z.strictObject({
        drainRateMps: z.number(),
        steadyUtilisation: unbounded,
        peakBacklog: z.number(),
        maxAgeSec: unbounded,
        ageUtilisation: unbounded,
      }),
    )
    .optional(),
});
export type QueueMetrics = z.infer<typeof queueMetricsSchema>;

export const pathWitnessSchema = z.strictObject({
  pathId: z.string(),
  class: z.enum(['read', 'write']),
  branch: z.enum(['all', 'hit', 'miss']),
  active: z.boolean(),
  nodeIds: z.array(z.string()),
  edgeIds: z.array(z.string()),
  totalMs: unstable,
  hops: z.array(
    z.strictObject({
      nodeId: z.string(),
      edgeId: z.string().nullable(),
      ms: unstable,
      pointer: z.string(),
    }),
  ),
});
export type PathWitness = z.infer<typeof pathWitnessSchema>;

export const regimeResultSchema = z.strictObject({
  entryRps: z.strictObject({
    offered: z.number(),
    admitted: z.number(),
    shed: z.number(),
    waiting: z.number(),
  }),
  nodes: z.record(z.string(), nodeMetricsSchema),
  edges: z.record(
    z.string(),
    z.strictObject({ readRps: z.number(), writeRps: z.number(), bytesPerSec: z.number() }),
  ),
  queues: z.record(z.string(), queueMetricsSchema),
  latency: z.strictObject({
    e2eMs: unstable,
    readMs: unstable,
    writeMs: unstable,
    hitWeightedMs: unstable,
    confidence: z.enum(['high', 'medium', 'low']),
    criticalPath: z.array(z.string()),
    paths: z.array(pathWitnessSchema),
    criticalPathId: z.string().nullable(),
    asyncCompletionSec: z.record(z.string(), unbounded),
  }),
});
export type RegimeResult = z.infer<typeof regimeResultSchema>;

export const timelineSchema = z.strictObject({
  horizonSec: z.number(),
  peakEverySec: z.number().nullable(),
  recoveryOverlapsNextPeak: z.boolean(),
  entry: z.array(
    z.strictObject({
      startSec: z.number(),
      endSec: z.number(),
      regime: regimeSchema,
      offeredRps: z.number(),
      admittedRps: z.number(),
      shedRps: z.number(),
    }),
  ),
  queues: z.record(
    z.string(),
    z.array(
      z.strictObject({
        startSec: z.number(),
        endSec: z.number(),
        regime: regimeSchema,
        inflowMps: z.number(),
        drainMps: z.number(),
        openingBacklog: z.number(),
        closingBacklog: z.number(),
        departures: z.number(),
        pointer: z.string(),
      }),
    ),
  ),
});
export type Timeline = z.infer<typeof timelineSchema>;

export const priceIssueSchema = z.strictObject({
  code: z.literal('E_PRICE_MISSING'),
  item: z.string(),
  nodeId: z.string().optional(),
  message: z.string(),
});
export type PriceIssue = z.infer<typeof priceIssueSchema>;

const priceRefBase = {
  priceId: z.string(),
  unitPriceUsd: z.string(),
  unit: z.string(),
  region: z.string(),
  pricingModel: z.string(),
  sourceUrl: z.string(),
  retrievedAt: z.string(),
};
export const priceRefSchema = z.discriminatedUnion('origin', [
  z.strictObject({ ...priceRefBase, origin: z.literal('organiser_chart'), chartId: z.string() }),
  z.strictObject({ ...priceRefBase, origin: z.literal('aws_reference'), sku: z.string() }),
]);
export type PriceRef = z.infer<typeof priceRefSchema>;

export const costLineSchema = z
  .strictObject({
    nodeId: z.string().nullable(),
    item: z.string(),
    elasticity: z.enum(['fixed', 'autoscaled', 'per-request']),
    quantity: z.number(),
    unit: z.string(),
    microUsd: z.number().int(),
    priceRefs: z.tuple([priceRefSchema], priceRefSchema),
    derivation: z.string(),
  })
  .meta({ id: 'CostLine' });
export type CostLine = z.infer<typeof costLineSchema>;

export const pricedCostSchema = z.strictObject({
  status: z.literal('AVAILABLE'),
  totalMicroUsd: z.number().int(),
  peakProvisionedMicroUsd: z.number().int(),
  byNode: z.record(z.string(), z.number().int()),
  sharedMicroUsd: z.number().int(),
  lines: z.array(costLineSchema),
  snapshot: z.strictObject({ id: z.string(), retrievedAt: z.string() }),
});
export type PricedCost = z.infer<typeof pricedCostSchema>;

export const unavailableCostSchema = z.strictObject({
  status: z.literal('UNAVAILABLE'),
  reason: priceIssueSchema,
});
export type UnavailableCost = z.infer<typeof unavailableCostSchema>;
export type CostResult = PricedCost | UnavailableCost;

export const measuredCheckSchema = z.strictObject({
  check: z.enum(['throughput', 'latency', 'budget']),
  regime: regimeSchema.optional(),
  status: z.enum(['PASS', 'FAIL']),
  actual: z.union([z.number(), z.literal('unstable'), z.literal('unbounded')]),
  target: z.number(),
  unit: z.string(),
  margin: z.number().nullable(),
  evidencePointer: z.string(),
  limiting: z
    .strictObject({ nodeId: z.string(), metric: z.string(), threshold: z.number() })
    .optional(),
});
export type MeasuredCheck = z.infer<typeof measuredCheckSchema>;

export const unavailableBudgetSchema = z.strictObject({
  check: z.literal('budget'),
  status: z.literal('UNAVAILABLE'),
  reason: priceIssueSchema,
  target: z.number(),
  unit: z.literal('microUSD'),
});
export type UnavailableBudget = z.infer<typeof unavailableBudgetSchema>;
export type Check = MeasuredCheck | UnavailableBudget;

export const assessedVerdictSchema = z.strictObject({
  overall: z.enum(['FEASIBLE', 'INFEASIBLE']),
  checks: z.array(measuredCheckSchema),
});
export type AssessedVerdict = z.infer<typeof assessedVerdictSchema>;

export const unpricedVerdictSchema = z.strictObject({
  overall: z.enum(['UNAVAILABLE', 'INFEASIBLE']),
  reason: priceIssueSchema,
  checks: z.array(z.union([measuredCheckSchema, unavailableBudgetSchema])),
});
export type UnpricedVerdict = z.infer<typeof unpricedVerdictSchema>;
export type Verdict = AssessedVerdict | UnpricedVerdict;

export const derivationSchema = z
  .strictObject({
    formulaId: z.string(),
    expression: z.string(),
    inputs: z.record(z.string(), z.union([z.number(), z.string()])),
    value: z.union([z.number(), z.string()]),
  })
  .meta({ id: 'Derivation' });
export type Derivation = z.infer<typeof derivationSchema>;

export const engineVersionsSchema = z.strictObject({
  engine: z.string(),
  catalog: z.string(),
  pricingSnapshot: z.string(),
  assumptions: z.string(),
});
export type EngineVersions = z.infer<typeof engineVersionsSchema>;

const validBase = {
  valid: z.literal(true),
  inputHash: z.string(),
  resultHash: z.string(),
  versions: engineVersionsSchema,
  inputs: z.strictObject({
    workload: workloadSchema,
    constraints: constraintsSchema,
    settings: settingsSchema,
  }),
  regimes: z.object({ baseline: regimeResultSchema }).catchall(regimeResultSchema),
  ceilings: z.strictObject({
    systemMaxRps: ceilingSchema,
    breaksAtRps: ceilingSchema,
    breaksAtNodeId: z.string().optional(),
    breaksAtDimension: z.string().optional(),
  }),
  assumptionsApplied: z.array(
    z.strictObject({
      key: z.string(),
      value: z.unknown(),
      source: z.enum(['profile', 'global']),
    }),
  ),
  issues: z.array(issueSchema),
  derivations: z.record(z.string(), derivationSchema),
  timeline: timelineSchema,
};

export const validResultSchema = z
  .union([
    z.strictObject({ ...validBase, cost: pricedCostSchema, verdict: assessedVerdictSchema }),
    z.strictObject({ ...validBase, cost: unavailableCostSchema, verdict: unpricedVerdictSchema }),
  ])
  .meta({ id: 'ValidResult' });
export type ValidResult = z.infer<typeof validResultSchema>;

export const invalidResultSchema = z.strictObject({
  valid: z.literal(false),
  issues: z.array(issueSchema),
});
export type InvalidResult = z.infer<typeof invalidResultSchema>;

export const engineResultSchema = z.union([invalidResultSchema, validResultSchema]);
export type EngineResult = z.infer<typeof engineResultSchema>;

export const versionStateSchema = z.enum(['invalid', 'pending', 'verified']);
export type VersionState = z.infer<typeof versionStateSchema>;

export const savedVersionSchema = z
  .discriminatedUnion('state', [
    z.strictObject({
      versionId: z.string(),
      docHash: z.string(),
      issues: z.array(issueSchema),
      clientRev: z.number().int().optional(),
      state: z.literal('invalid'),
      inputHash: z.null(),
      runId: z.null(),
      resultHash: z.null(),
    }),
    z.strictObject({
      versionId: z.string(),
      docHash: z.string(),
      issues: z.array(issueSchema),
      clientRev: z.number().int().optional(),
      state: z.literal('pending'),
      inputHash: z.string(),
      runId: z.null(),
      resultHash: z.null(),
      runError: z.enum(['E_ENGINE_TIMEOUT', 'E_UNAVAILABLE']),
    }),
    z.strictObject({
      versionId: z.string(),
      docHash: z.string(),
      issues: z.array(issueSchema),
      clientRev: z.number().int().optional(),
      state: z.literal('verified'),
      inputHash: z.string(),
      runId: z.string(),
      resultHash: z.string(),
    }),
  ])
  .meta({ id: 'SavedVersion' });
export type SavedVersion = z.infer<typeof savedVersionSchema>;

export const storedRunSchema = z
  .strictObject({
    runId: z.string(),
    input: engineInputSchema,
    result: validResultSchema,
    durationMs: z.number(),
  })
  .meta({ id: 'StoredRun' });
export type StoredRun = z.infer<typeof storedRunSchema>;
