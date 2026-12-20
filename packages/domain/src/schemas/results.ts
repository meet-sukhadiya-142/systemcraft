import { z } from 'zod';
import { RunId, Sha256Hex, VersionId } from '../ids.js';
import { JsonPointer } from '../pointer.js';
import {
  DateOrTimestamp,
  DecimalString,
  Elasticity,
  HttpUrl,
  MicroUsd,
  Revision,
} from './common.js';
import { LatencyModel } from './catalog.js';
import { Constraints, EngineInput, ReadWrite, Settings, Workload } from './graph.js';

// CONTRACTS §3.3 [A§11.1 unless marked] engine results.

export const Regime = z.enum(['baseline', 'peak', 'surge', 'recovery']);
export type Regime = z.infer<typeof Regime>;

const Unstable = z.literal('unstable');
const Unbounded = z.literal('unbounded');
const MsOrUnstable = z.union([z.number(), Unstable]);
const NumberOrUnbounded = z.union([z.number(), Unbounded]);

export const Ceiling = z.union([z.number(), Unbounded, z.literal('unresolved')]);
export type Ceiling = z.infer<typeof Ceiling>;

/** [GD] */
export const Issue = z.strictObject({
  code: z.string().min(1),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  /** 'V1'…'V11', a checklist rule or a gate. */
  ruleId: z.string().optional(),
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
  /** JSON Pointer into the ArchitectureDoc. */
  field: JsonPointer.optional(),
  hint: z.string().optional(),
});
export type Issue = z.infer<typeof Issue>;

/** Versions every run carries. */
export const RunVersions = z.strictObject({
  engine: z.string().min(1),
  catalog: z.string().min(1),
  pricingSnapshot: z.string().min(1),
  assumptions: z.string().min(1),
});
export type RunVersions = z.infer<typeof RunVersions>;

/** Run versions plus the knowledge bundle (ScenarioBasis, SearchScope, ContinuationRecord). */
export const BasisVersions = RunVersions.extend({ knowledge: z.string().min(1) });
export type BasisVersions = z.infer<typeof BasisVersions>;

/** One witness per class and cache branch, e.g. I1 'read:miss' (the critical path), 'read:hit' and 'write'. */
export const PathWitness = z.strictObject({
  pathId: z.string().min(1),
  class: ReadWrite,
  branch: z.enum(['all', 'hit', 'miss']),
  active: z.boolean(),
  nodeIds: z.array(z.string()),
  edgeIds: z.array(z.string()),
  totalMs: MsOrUnstable,
  hops: z.array(
    z.strictObject({
      nodeId: z.string(),
      edgeId: z.string().nullable(),
      ms: MsOrUnstable,
      pointer: JsonPointer,
    }),
  ),
});
export type PathWitness = z.infer<typeof PathWitness>;

/** The engine's fluid-model intervals (A§9.6), rendered from data and never recomputed in the UI. */
export const Timeline = z.strictObject({
  horizonSec: z.number(),
  peakEverySec: z.number().nullable(),
  recoveryOverlapsNextPeak: z.boolean(),
  entry: z.array(
    z.strictObject({
      startSec: z.number(),
      endSec: z.number(),
      regime: Regime,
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
        regime: Regime,
        inflowMps: z.number(),
        drainMps: z.number(),
        openingBacklog: z.number(),
        closingBacklog: z.number(),
        departures: z.number(),
        pointer: JsonPointer,
      }),
    ),
  ),
});
export type Timeline = z.infer<typeof Timeline>;

export const Health = z.enum(['idle', 'healthy', 'warning', 'critical', 'elastic']);
export type Health = z.infer<typeof Health>;

export const NodeMetrics = z.strictObject({
  offered: z.strictObject({
    readRps: z.number(),
    writeRps: z.number(),
    opsPerSec: z.number().optional(),
    bytesPerSec: z.number(),
  }),
  capacity: z.record(z.string(), z.number()),
  utilisation: z.record(z.string(), NumberOrUnbounded),
  rho: z.union([z.number(), Unbounded, z.literal('not_applicable')]),
  binding: z.string().optional(),
  health: Health,
  model: LatencyModel,
  servers: z.number().optional(),
  serviceMs: z.number().optional(),
  waitMs: z.number().optional(),
  latencyMs: z.strictObject({ read: MsOrUnstable.optional(), write: MsOrUnstable.optional() }),
  effectiveReplicas: z.number().optional(),
  ceilingEntryRps: Ceiling,
});
export type NodeMetrics = z.infer<typeof NodeMetrics>;

export const QueueMetrics = z.strictObject({
  arrivalMps: z.number(),
  drainRateMps: z.number(),
  steadyUtilisation: NumberOrUnbounded,
  peakBacklog: z.number(),
  endBacklog: z.number(),
  departures: z.number(),
  drainSec: NumberOrUnbounded,
  maxAgeSec: NumberOrUnbounded,
  ageUtilisation: NumberOrUnbounded,
  retentionOk: z.boolean(),
});
export type QueueMetrics = z.infer<typeof QueueMetrics>;

export const RegimeResult = z.strictObject({
  entryRps: z.strictObject({
    offered: z.number(),
    admitted: z.number(),
    shed: z.number(),
    waiting: z.number(),
  }),
  nodes: z.record(z.string(), NodeMetrics),
  edges: z.record(
    z.string(),
    z.strictObject({ readRps: z.number(), writeRps: z.number(), bytesPerSec: z.number() }),
  ),
  queues: z.record(z.string(), QueueMetrics),
  latency: z
    .strictObject({
      e2eMs: MsOrUnstable,
      readMs: MsOrUnstable,
      writeMs: MsOrUnstable,
      hitWeightedMs: MsOrUnstable,
      confidence: z.enum(['high', 'medium', 'low']),
      criticalPath: z.array(z.string()),
      paths: z.array(PathWitness),
      /** The slowest active sync path (its totalMs = e2eMs); null when idle. */
      criticalPathId: z.string().nullable(),
      asyncCompletionSec: z.record(z.string(), NumberOrUnbounded),
    })
    .refine(
      (latency) =>
        latency.criticalPathId === null ||
        latency.paths.some((path) => path.pathId === latency.criticalPathId),
      { message: 'criticalPathId names one of paths[].pathId', path: ['criticalPathId'] },
    ),
});
export type RegimeResult = z.infer<typeof RegimeResult>;

export const PriceIssue = z.strictObject({
  code: z.literal('E_PRICE_MISSING'),
  item: z.string(),
  nodeId: z.string().optional(),
  message: z.string(),
});
export type PriceIssue = z.infer<typeof PriceIssue>;

const PriceRefBase = z.strictObject({
  priceId: z.string().min(1),
  unitPriceUsd: DecimalString,
  unit: z.string(),
  region: z.string(),
  pricingModel: z.string(),
  sourceUrl: HttpUrl,
  retrievedAt: DateOrTimestamp,
});
export const PriceRef = z.discriminatedUnion('origin', [
  /** A§5.15: the chart row is required. */
  PriceRefBase.extend({ origin: z.literal('organiser_chart'), chartId: z.string().min(1) }),
  /** The offer SKU is required. */
  PriceRefBase.extend({ origin: z.literal('aws_reference'), sku: z.string().min(1) }),
]);
export type PriceRef = z.infer<typeof PriceRef>;

export const CostLine = z.strictObject({
  nodeId: z.string().nullable(),
  item: z.string(),
  elasticity: Elasticity,
  quantity: z.number(),
  unit: z.string(),
  microUsd: MicroUsd,
  priceRefs: z.tuple([PriceRef], PriceRef),
  derivation: z.string(),
});
export type CostLine = z.infer<typeof CostLine>;

export const PricedCost = z
  .strictObject({
    status: z.literal('AVAILABLE'),
    totalMicroUsd: MicroUsd,
    peakProvisionedMicroUsd: MicroUsd,
    byNode: z.record(z.string(), MicroUsd),
    sharedMicroUsd: MicroUsd,
    lines: z.array(CostLine),
    snapshot: z.strictObject({ id: z.string().min(1), retrievedAt: DateOrTimestamp }),
  })
  .superRefine((cost, ctx) => {
    // A§8.9: total = sum(lines) = sum(byNode) + shared, compared exactly in micro-USD.
    const total = BigInt(cost.totalMicroUsd);
    const lines = cost.lines.reduce((sum, line) => sum + BigInt(line.microUsd), 0n);
    const allocated = Object.values(cost.byNode).reduce(
      (sum, microUsd) => sum + BigInt(microUsd),
      BigInt(cost.sharedMicroUsd),
    );
    if (lines !== total) {
      ctx.addIssue({
        code: 'custom',
        message: 'totalMicroUsd equals the sum of the lines',
        path: ['totalMicroUsd'],
      });
    }
    if (allocated !== total) {
      ctx.addIssue({
        code: 'custom',
        message: 'totalMicroUsd equals sum(byNode) + sharedMicroUsd',
        path: ['byNode'],
      });
    }
  });
export type PricedCost = z.infer<typeof PricedCost>;

export const UnavailableCost = z.strictObject({
  status: z.literal('UNAVAILABLE'),
  reason: PriceIssue,
});
export type UnavailableCost = z.infer<typeof UnavailableCost>;

export const CostResult = z.discriminatedUnion('status', [PricedCost, UnavailableCost]);
export type CostResult = z.infer<typeof CostResult>;

export const MeasuredCheck = z.strictObject({
  check: z.enum(['throughput', 'latency', 'budget']),
  regime: Regime.optional(),
  status: z.enum(['PASS', 'FAIL']),
  actual: z.union([z.number(), Unstable, Unbounded]),
  target: z.number(),
  unit: z.string(),
  margin: z.number().nullable(),
  evidencePointer: JsonPointer,
  limiting: z
    .strictObject({ nodeId: z.string(), metric: z.string(), threshold: z.number() })
    .optional(),
});
export type MeasuredCheck = z.infer<typeof MeasuredCheck>;

export const FailedCheck = MeasuredCheck.extend({ status: z.literal('FAIL') });
export type FailedCheck = z.infer<typeof FailedCheck>;

export const OperationalCheck = MeasuredCheck.extend({ check: z.enum(['throughput', 'latency']) });
export type OperationalCheck = z.infer<typeof OperationalCheck>;

/** Unavailable measurements omit amount, actual and margin but keep the budget target. */
export const UnavailableBudget = z.strictObject({
  check: z.literal('budget'),
  status: z.literal('UNAVAILABLE'),
  reason: PriceIssue,
  target: z.number(),
  unit: z.literal('microUSD'),
});
export type UnavailableBudget = z.infer<typeof UnavailableBudget>;

export const Check = z.union([MeasuredCheck, UnavailableBudget]);
export type Check = z.infer<typeof Check>;

export const AssessedVerdict = z.strictObject({
  overall: z.enum(['FEASIBLE', 'INFEASIBLE']),
  checks: z.array(MeasuredCheck),
});
export type AssessedVerdict = z.infer<typeof AssessedVerdict>;

/**
 * `checks` is `[...OperationalCheck[], UnavailableBudget]` in the contract. Zod tuples cannot put a rest element
 * first, so the inferred type is the wider array and the refinement enforces that exactly the last check is the
 * unavailable budget.
 */
export const UnpricedVerdict = z.strictObject({
  overall: z.enum(['UNAVAILABLE', 'INFEASIBLE']),
  reason: PriceIssue,
  checks: z
    .array(z.union([OperationalCheck, UnavailableBudget]))
    .refine(
      (checks) =>
        checks.length > 0 &&
        checks.every(
          (check, index) => (check.status === 'UNAVAILABLE') === (index === checks.length - 1),
        ),
      {
        message:
          'Unpriced checks are operational checks followed by exactly one unavailable budget check',
      },
    ),
});
export type UnpricedVerdict = z.infer<typeof UnpricedVerdict>;

export const Verdict = z.union([AssessedVerdict, UnpricedVerdict]);
export type Verdict = z.infer<typeof Verdict>;

export const Derivation = z.strictObject({
  formulaId: z.string().min(1),
  expression: z.string(),
  inputs: z.record(z.string(), z.union([z.number(), z.string()])),
  value: z.union([z.number(), z.string()]),
});
export type Derivation = z.infer<typeof Derivation>;

const ValidResultBase = z.strictObject({
  valid: z.literal(true),
  inputHash: Sha256Hex,
  resultHash: Sha256Hex,
  versions: RunVersions,
  inputs: z.strictObject({ workload: Workload, constraints: Constraints, settings: Settings }),
  regimes: z.strictObject({
    baseline: RegimeResult,
    peak: RegimeResult.optional(),
    surge: RegimeResult.optional(),
    recovery: RegimeResult.optional(),
  }),
  ceilings: z.strictObject({
    systemMaxRps: Ceiling,
    breaksAtRps: Ceiling,
    breaksAtNodeId: z.string().optional(),
    breaksAtDimension: z.string().optional(),
  }),
  assumptionsApplied: z.array(
    z.strictObject({ key: z.string(), value: z.unknown(), source: z.enum(['profile', 'global']) }),
  ),
  /** No blocking graph errors. */
  issues: z.array(Issue),
  /** Key = JSON Pointer. */
  derivations: z.record(JsonPointer, Derivation),
  timeline: Timeline,
});

function samePriceIssue(a: PriceIssue, b: PriceIssue): boolean {
  return a.code === b.code && a.item === b.item && a.nodeId === b.nodeId && a.message === b.message;
}

function anyFail(checks: readonly { status: string }[]): boolean {
  return checks.some((check) => check.status === 'FAIL');
}

export const PricedValidResult = ValidResultBase.extend({
  cost: PricedCost,
  verdict: AssessedVerdict,
}).superRefine((result, ctx) => {
  // A§8.10 precedence, enforced on ingestion (A§11.1): any FAIL → INFEASIBLE; only all PASS → FEASIBLE.
  if ((result.verdict.overall === 'INFEASIBLE') !== anyFail(result.verdict.checks)) {
    ctx.addIssue({
      code: 'custom',
      message: 'INFEASIBLE exactly when a check FAILs, otherwise FEASIBLE',
      path: ['verdict', 'overall'],
    });
  }
});
export const UnpricedValidResult = ValidResultBase.extend({
  cost: UnavailableCost,
  verdict: UnpricedVerdict,
}).superRefine((result, ctx) => {
  // §3.3 invariants: one PriceIssue everywhere; A§8.10 precedence: INFEASIBLE exactly when an operational check
  // FAILs, otherwise UNAVAILABLE.
  const budget = result.verdict.checks.at(-1);
  const reasons = [
    result.verdict.reason,
    ...(budget?.status === 'UNAVAILABLE' ? [budget.reason] : []),
  ];
  if (!reasons.every((reason) => samePriceIssue(reason, result.cost.reason))) {
    ctx.addIssue({
      code: 'custom',
      message: 'cost, budget and verdict reasons differ',
      path: ['verdict'],
    });
  }
  if ((result.verdict.overall === 'INFEASIBLE') !== anyFail(result.verdict.checks)) {
    ctx.addIssue({
      code: 'custom',
      message: 'INFEASIBLE exactly when an operational check FAILs, otherwise UNAVAILABLE',
      path: ['verdict', 'overall'],
    });
  }
});
export const ValidResult = z.union([PricedValidResult, UnpricedValidResult]);
export type ValidResult = z.infer<typeof ValidResult>;

export const InvalidResult = z.strictObject({ valid: z.literal(false), issues: z.array(Issue) });
export type InvalidResult = z.infer<typeof InvalidResult>;

/** `valid` means structurally evaluable, not feasible. */
export const EngineResult = z.union([InvalidResult, ValidResult]);
export type EngineResult = z.infer<typeof EngineResult>;

/** [errata 2026-12-18] Three save outcomes; a malformed body is rejected with 422 and never stored. */
const SavedVersionBase = z.strictObject({
  versionId: VersionId,
  docHash: Sha256Hex,
  issues: z.array(Issue),
  clientRev: Revision.optional(),
});
export const SavedVersion = z.discriminatedUnion('state', [
  /** Storable, not evaluable (G1/G2 errors). */
  SavedVersionBase.extend({
    state: z.literal('invalid'),
    inputHash: z.null(),
    runId: z.null(),
    resultHash: z.null(),
  }),
  /** Valid; the canonical run is not stored yet. */
  SavedVersionBase.extend({
    state: z.literal('pending'),
    inputHash: Sha256Hex,
    runId: z.null(),
    resultHash: z.null(),
    runError: z.enum(['E_ENGINE_TIMEOUT', 'E_UNAVAILABLE']),
  }),
  SavedVersionBase.extend({
    state: z.literal('verified'),
    inputHash: Sha256Hex,
    runId: RunId,
    resultHash: Sha256Hex,
  }),
]);
export type SavedVersion = z.infer<typeof SavedVersion>;

/** A version resolves its run through (project_id, input_hash). */
export const StoredRun = z.strictObject({
  runId: RunId,
  input: EngineInput,
  result: ValidResult,
  durationMs: z.number(),
});
export type StoredRun = z.infer<typeof StoredRun>;
