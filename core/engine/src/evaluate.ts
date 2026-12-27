import { NumericRangeError, quantityRatio, roundHalfEven } from '@systemcraft/catalog';
import {
  type ArchitectureDoc,
  type Bundles,
  CanonicalJsonError,
  canonicalJson,
  type Ceiling,
  type Check,
  type EngineInput,
  engineInputSchema,
  type EngineResult,
  hashCanonical,
  isOutside,
  ISSUE_CODE_PARAM,
  type Issue,
  type MeasuredCheck,
  type NodeMetrics,
  type Regime,
  type RegimeResult,
  type ScenarioSpec,
  sha256Hex,
  type Timeline,
  toPointer,
  type ValidResult,
  withoutRdsDeployment,
} from '@systemcraft/domain';
import {
  addDims,
  type Dimension,
  healthOf,
  type NodeLatency,
  type NodeLoad,
  nodeLatency,
  nodeLoad,
} from './capacity.js';
import { type CostPeriod, computeCost, usd } from './cost.js';
import { Derivations } from './derive.js';
import { type BatchSpec, isClient, type Model, type Propagation } from './model.js';
import {
  classify,
  type Frac,
  frac,
  fracGreater,
  fracValue,
  finiteOr,
  fmt,
  clean,
} from './numeric.js';
import {
  applyFailure,
  type FailureTarget,
  loadedNodes,
  normaliseScenario,
  targetsOf,
} from './failure.js';
import { pathLatency } from './paths.js';
import { type PropagateOptions, propagate } from './propagate.js';
import { drainRates, type QueueSim, queueMetrics, simulateQueues } from './queue.js';
import { planRegimes, secondsByRegime } from './regimes.js';
import { validateAndResolve } from './validate.js';

export const ENGINE_VERSION = '0.13.0';

/**
 * The canonical engine input (A§8.2): nodes sorted by ID with the resolved tier and defaults merged into
 * config, edges sorted by ID; labels, names, layout and groups never reach the hash. What a node stands for does when it is
 * a system someone else runs, because the cost depends on it.
 */
export function canonicalise(
  doc: ArchitectureDoc,
  scenario: ScenarioSpec | undefined,
  bundles: Bundles,
): unknown {
  const spec = normaliseScenario(scenario);
  const byId = <T extends { id: string }>(list: readonly T[]): T[] =>
    [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    nodes: byId(doc.nodes).map((saved) => {
      const node = withoutRdsDeployment(saved);
      const variant = bundles.catalog.variants.find((v) => v.id === node.variant);
      const tier = node.tier ?? variant?.defaultTier;
      return {
        id: node.id,
        type: node.type,
        variant: node.variant,
        ...(tier === undefined ? {} : { tier }),
        config: { ...(variant?.defaults ?? {}), ...node.config },
        ...(node.policies === undefined ? {} : { policies: node.policies }),
        ...(isOutside(node) ? { standsFor: node.standsFor } : {}),
      };
    }),
    edges: byId(doc.edges),
    workload: doc.workload,
    constraints: doc.constraints,
    settings: doc.settings,
    ...(spec === undefined ? {} : { scenario: spec }),
  };
}

export function versionsOf(bundles: Bundles): ValidResult['versions'] {
  return {
    engine: ENGINE_VERSION,
    catalog: bundles.catalog.version,
    pricingSnapshot: bundles.pricing.snapshotId,
    assumptions: bundles.assumptions.version,
  };
}

/** SHA-256 over the canonical input plus every version and bundle digest that can change the result. */
export function inputHashOf(canonical: unknown, bundles: Bundles): string {
  return sha256Hex(
    canonicalJson({
      input: canonical,
      versions: versionsOf(bundles),
      digests: {
        catalog: bundles.catalog.digest,
        pricing: bundles.pricing.digest,
        assumptions: bundles.assumptions.digest,
      },
    }),
  );
}

const invalid = (issues: Issue[]): EngineResult => ({ valid: false, issues });

const byIdOrder = <T extends { id: string }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** Rebuilds plain objects with their keys sorted; arrays keep their order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    out[key] = sortKeys((value as Record<string, unknown>)[key]);
  }
  return out;
}

/**
 * The document every later stage reads: nodes and edges sorted by ID and every object's keys sorted, so
 * the result depends only on what the input hash covers, never on list or key order (A§2.8 B7).
 */
export function normaliseDoc(doc: ArchitectureDoc): ArchitectureDoc {
  const sorted = sortKeys(doc) as ArchitectureDoc;
  return { ...sorted, nodes: byIdOrder(sorted.nodes), edges: byIdOrder(sorted.edges) };
}

function schemaIssues(error: {
  issues: readonly {
    path: readonly PropertyKey[];
    message: string;
    code: string;
    params?: unknown;
  }[];
}): Issue[] {
  return error.issues.map((issue) => {
    const params = (issue as { params?: Record<string, unknown> }).params;
    const code =
      typeof params?.[ISSUE_CODE_PARAM] === 'string'
        ? (params[ISSUE_CODE_PARAM] as string)
        : 'E_CONFIG_RANGE';
    const path = issue.path.filter((p) => p !== 'doc');
    return {
      code,
      severity: 'error',
      message: issue.message,
      field: toPointer(path),
      ruleId: 'V0',
    };
  });
}

interface RegimeWork {
  name: Regime;
  rps: number;
  prop: Propagation;
  loads: Map<string, NodeLoad>;
  latency: Map<string, NodeLatency>;
}

interface NodeCeiling {
  ceiling: Ceiling;
  /** Entry rate at which the node saturates (ρ = 1). */
  saturation?: number;
  beta?: number;
  v0?: number;
}

/**
 * `ceiling.beta` (A§8.7): β is the binding utilisation per entry RPS from the unit pass. With constant
 * load from schedules, a zero pass gives the floor v₀ and β = v₁ − v₀, so R = (0.95 − v₀) ÷ β.
 */
function nodeCeiling(load: NodeLoad | undefined, zero: NodeLoad | undefined): NodeCeiling {
  const b = load?.binding;
  if (!b || b.util.num <= 0) return { ceiling: 'unbounded' };
  if (b.util.den <= 0) return { ceiling: 0, saturation: 0 };
  if (!zero) {
    return {
      ceiling: (0.95 * b.util.den) / b.util.num,
      saturation: b.util.den / b.util.num,
      beta: b.util.num / b.util.den,
      v0: 0,
    };
  }
  const z = zero.dims.find((d) => d.dim === b.dim);
  const v0Raw = z ? fracValue(z.util) : 0;
  const v0 = v0Raw === 'unbounded' ? Number.POSITIVE_INFINITY : v0Raw;
  const beta = b.util.num / b.util.den - v0;
  if (v0 >= 0.95) return { ceiling: 0, saturation: v0 >= 1 ? 0 : (1 - v0) / beta, beta, v0 };
  if (!(beta > 0)) return { ceiling: 'unbounded', beta, v0 };
  return { ceiling: (0.95 - v0) / beta, saturation: (1 - v0) / beta, beta, v0 };
}

const loadsOf = (model: Model, prop: Propagation): Map<string, NodeLoad> =>
  new Map(model.nodeIds.map((id) => [id, nodeLoad(model, model.nodes.get(id) as never, prop)]));

const PEAK_LIKE = new Set<Regime>(['peak', 'surge', 'recovery']);

/** Queue dimensions from the fluid simulation (A§8.6): steady drain, and age, retention and drain time after a burst. */
function queueDims(
  sim: QueueSim,
  regime: Regime,
  asyncTargetSec: number,
  recoveryWindowSec: number | undefined,
): Dimension[] {
  const dims: Dimension[] = [];
  const burst = regime === 'peak' || regime === 'surge';
  const m = sim.arrivals.get(regime) ?? sim.arrivals.get('baseline') ?? 0;
  // During a burst the queue absorbs arrivals above μ by design; age, retention and drain time bind instead.
  if (Number.isFinite(sim.mu) && !burst) {
    dims.push({
      dim: 'steadyDrain',
      capacity: sim.mu,
      util: frac(m, sim.mu),
      formulaId: 'queue.drain',
      expression: `arrivals ÷ drain μ = ${fmt(m)} ÷ ${fmt(sim.mu)}`,
      inputs: { arrivalMps: m, drainRateMps: sim.mu },
    });
  }
  if (!PEAK_LIKE.has(regime) || !(sim.peakBacklog > 0)) return dims;
  const age = sim.maxAgeSec;
  const ageFrac = age === 'unbounded' ? frac(1, 0) : frac(age, asyncTargetSec);
  dims.push({
    dim: 'age',
    capacity: asyncTargetSec,
    util: ageFrac,
    formulaId: 'queue.age',
    expression: `oldest message age ÷ async target = ${fmt(age)} ÷ ${fmt(asyncTargetSec)}`,
    inputs: { maxAgeSec: age, asyncTargetSec },
  });
  if (sim.retentionSec !== undefined) {
    dims.push({
      dim: 'retention',
      capacity: sim.retentionSec,
      util: age === 'unbounded' ? frac(1, 0) : frac(age, sim.retentionSec),
      formulaId: 'queue.age',
      expression: `oldest message age ÷ retention = ${fmt(age)} ÷ ${fmt(sim.retentionSec)}`,
      inputs: { maxAgeSec: age, retentionSec: sim.retentionSec },
    });
  }
  if (recoveryWindowSec !== undefined) {
    const d = sim.drainSec;
    dims.push({
      dim: 'drainTime',
      capacity: recoveryWindowSec,
      util: d === 'unbounded' ? frac(1, 0) : frac(d, recoveryWindowSec),
      formulaId: 'queue.drain',
      expression: `drain time ÷ time to the next peak = ${fmt(d)} ÷ ${fmt(recoveryWindowSec)}`,
      inputs: { drainSec: d, recoveryWindowSec },
    });
  }
  return dims;
}

/**
 * The batch behind a buffer against its window (A§8.6, errata 2026-12-27). Workers are handed no more than they can take,
 * so their own load never shows a batch that ends too late: everything that arrives within the window has to be worked
 * off within it. Measured against the full rate of the consumers, so it is Critical exactly when the pace they keep for
 * good (μ) is too slow. A stream counts its slowest reader.
 */
function batchWindowDim(
  sim: QueueSim,
  batch: BatchSpec,
  /** Messages of the batch a second, spread over its window. */
  batchMps: number,
  entry: Timeline['entry'],
  drainCap: number,
): Dimension | undefined {
  const mu = Math.min(sim.mu, ...(sim.readers ?? []).map((r) => r.sim.mu));
  if (!(batchMps > 0) || !Number.isFinite(mu)) return undefined;
  // The first peak and the batch both start at 0.
  const others = entry.reduce((sum, { startSec, endSec, regime }) => {
    const seconds = Math.max(0, Math.min(endSec, batch.windowSec) - startSec);
    return sum + (sim.arrivals.get(regime) ?? 0) * seconds;
  }, 0);
  const required = batchMps + others / batch.windowSec;
  const capacity = mu / drainCap;
  return {
    dim: 'batchWindow',
    capacity,
    util: frac(required, capacity),
    formulaId: 'queue.batchWindow',
    expression: `(batch + other arrivals in the window) ÷ W ÷ consumer rate = ${fmt(required)} ÷ ${fmt(capacity)}`,
    inputs: { requiredMps: required, consumerMps: capacity, windowSec: batch.windowSec },
  };
}

/** Evaluates one architecture deterministically (module 03): pure, total, never throws on user input. */
export function evaluate(input: unknown, bundles: Bundles): EngineResult {
  const parsed = engineInputSchema.safeParse(input);
  if (!parsed.success) return invalid(schemaIssues(parsed.error));
  try {
    return run(
      normaliseDoc(parsed.data.doc),
      sortKeys(normaliseScenario(parsed.data.scenario)) as ScenarioSpec | undefined,
      bundles,
    );
  } catch (error) {
    if (error instanceof CanonicalJsonError || error instanceof NumericRangeError) {
      return invalid([
        {
          code: 'E_NUMERIC_RANGE',
          severity: 'error',
          message: `A value is out of the supported numeric range: ${error.message}`,
        },
      ]);
    }
    throw error;
  }
}

/** The validation half of `evaluate` (schema, V1–V11, scenario): cheap, run before any evaluation. */
export function validate(input: unknown, bundles: Bundles): Issue[] {
  const parsed = engineInputSchema.safeParse(input);
  if (!parsed.success) return schemaIssues(parsed.error);
  const values = new Map(bundles.assumptions.entries.map((e) => [e.key, e.value]));
  const assumption = (key: string, fallback: number): number => {
    const value = values.get(key);
    return typeof value === 'number' ? value : fallback;
  };
  try {
    const doc = normaliseDoc(parsed.data.doc);
    const validated = validateAndResolve(doc, bundles, assumption, new Map());
    if (!validated.model) return validated.issues;
    const scenario = normaliseScenario(parsed.data.scenario);
    const plan = planRegimes(doc, scenario);
    if ('code' in plan) return [...validated.issues, plan];
    return scenario?.kind === 'whatif'
      ? [...validated.issues, ...applyFailure(validated.model, doc, scenario, plan)]
      : validated.issues;
  } catch (error) {
    if (error instanceof CanonicalJsonError || error instanceof NumericRangeError) {
      return [
        {
          code: 'E_NUMERIC_RANGE',
          severity: 'error',
          message: `A value is out of the supported numeric range: ${error.message}`,
        },
      ];
    }
    throw error;
  }
}

export interface FailureScope {
  /** Nodes with traffic at this load. */
  loaded: string[];
  targets: FailureTarget[];
}

/** What the failure tests can act on at this load (A§9.4); null when the design does not validate. */
export function failureScope(input: EngineInput, bundles: Bundles): FailureScope | null {
  if (validate(input, bundles).some((i) => i.severity === 'error')) return null;
  const values = new Map(bundles.assumptions.entries.map((e) => [e.key, e.value]));
  const assumption = (key: string, fallback: number): number => {
    const value = values.get(key);
    return typeof value === 'number' ? value : fallback;
  };
  const doc = normaliseDoc(input.doc);
  const { model } = validateAndResolve(doc, bundles, assumption, new Map());
  const plan = planRegimes(doc, input.scenario);
  if (!model || 'code' in plan) return null;
  const loaded = loadedNodes(model, doc, plan);
  return { loaded: [...loaded], targets: targetsOf(model, loaded) };
}

function run(
  doc: ArchitectureDoc,
  scenario: ScenarioSpec | undefined,
  bundles: Bundles,
): EngineResult {
  const assumptionValues = new Map(bundles.assumptions.entries.map((e) => [e.key, e.value]));
  const used = new Map<string, unknown>();
  const assumption = (key: string, fallback: number): number => {
    const value = assumptionValues.get(key);
    if (typeof value === 'number') {
      used.set(key, value);
      return value;
    }
    return fallback;
  };

  const validated = validateAndResolve(doc, bundles, assumption, used);
  const model = validated.model;
  if (!model) return invalid(validated.issues);
  const plan = planRegimes(doc, scenario);
  if ('code' in plan) return invalid([...validated.issues, plan]);
  const issues = [...validated.issues];
  if (scenario?.kind === 'whatif') {
    issues.push(...applyFailure(model, doc, scenario, plan));
    if (issues.some((i) => i.severity === 'error')) return invalid(issues);
  }

  const canonical = canonicalise(doc, scenario, bundles);
  const inputHash = inputHashOf(canonical, bundles);
  const { readShare, payloadKB } = doc.workload;
  const derivations = new Derivations();
  const unit = propagate(model, 1, readShare, payloadKB, { unit: true });
  const unitLoads = loadsOf(model, unit);
  const hasSchedules = model.nodeIds.some(
    (id) => model.nodes.get(id)?.archetype === 'source.schedule',
  );
  const zeroLoads = hasSchedules
    ? loadsOf(model, propagate(model, 0, readShare, payloadKB, { unit: true }))
    : undefined;
  const ceilingOf = (id: string) => nodeCeiling(unitLoads.get(id), zeroLoads?.get(id));

  // Regime passes: limiters admit at most their limit, buffers pass on at most μ, and the workload batch
  // runs during the peak (or the baseline without one).
  const drains = drainRates(model);
  const batchRegime: Regime = plan.regimes.some((r) => r.name === 'peak') ? 'peak' : 'baseline';
  const regimeOpts = (name: Regime, extra: PropagateOptions = {}): PropagateOptions => ({
    clampLimiters: true,
    ...(drains.size ? { drain: drains } : {}),
    batch: name === batchRegime,
    ...extra,
  });
  const regimeProps = new Map<Regime, Propagation>(
    plan.regimes.map(({ name, rps }) => [
      name,
      propagate(model, rps, readShare, payloadKB, regimeOpts(name)),
    ]),
  );

  // Queue simulation over the month (A§8.6), on request traffic only.
  const simProps = new Map<Regime, Propagation>();
  for (const { name, rps } of plan.regimes) {
    const prop = regimeProps.get(name) as Propagation;
    simProps.set(
      name,
      model.batch && name === batchRegime && drains.size
        ? propagate(model, rps, readShare, payloadKB, regimeOpts(name, { batch: false }))
        : prop,
    );
  }
  const sims = drains.size ? simulateQueues(model, drains, plan.timeline, simProps) : [];
  const simById = new Map(sims.map((q) => [q.nodeId, q]));
  /** Every queue, and every reader of a stream: whoever has a backlog of its own. */
  const drained = sims.flatMap((q) =>
    q.readers
      ? q.readers.map(({ edgeId, sim }) => ({ id: edgeId, q: sim }))
      : [{ id: q.nodeId, q }],
  );
  const backlogged = new Set(
    drained
      .filter(
        ({ q }) =>
          q.peakBacklog > 0 && Number.isFinite(q.mu) && (q.arrivals.get('baseline') ?? 0) < q.mu,
      )
      .map(({ id }) => id),
  );
  const peakPlan = doc.workload.peak;
  const recoveryWindowSec =
    plan.timeline.peakEverySec !== null && peakPlan
      ? plan.timeline.peakEverySec - peakPlan.durationSec
      : undefined;
  for (const q of sims) plan.timeline.queues[q.nodeId] = q.segments;
  for (const { q } of drained) {
    if (
      q.peakBacklog > 0 &&
      recoveryWindowSec !== undefined &&
      (q.drainSec === 'unbounded' || q.drainSec > recoveryWindowSec)
    ) {
      plan.timeline.recoveryOverlapsNextPeak = true;
    }
  }
  const regimeList: { name: Regime; rps: number; prop: Propagation }[] = plan.regimes.map(
    ({ name, rps }) => ({ name, rps, prop: regimeProps.get(name) as Propagation }),
  );
  const baseline = plan.regimes.find((r) => r.name === 'baseline');
  if (backlogged.size > 0 && baseline) {
    regimeList.push({
      name: 'recovery',
      rps: baseline.rps,
      prop: propagate(
        model,
        baseline.rps,
        readShare,
        payloadKB,
        regimeOpts('recovery', { forceDrain: backlogged, batch: false }),
      ),
    });
  }

  // What a batch puts on each buffer, however little its consumers can take.
  const batchFlow =
    model.batch && drains.size
      ? propagate(model, 0, readShare, payloadKB, { requests: false, batch: true })
      : undefined;

  const works: RegimeWork[] = regimeList.map(({ name, rps, prop }) => {
    const loads = new Map<string, NodeLoad>();
    const latency = new Map<string, NodeLatency>();
    for (const id of model.nodeIds) {
      const node = model.nodes.get(id);
      if (!node) continue;
      const load = nodeLoad(model, node, prop);
      const sim = simById.get(id);
      if (sim) addDims(load, queueDims(sim, name, model.asyncTargetSec, recoveryWindowSec));
      if (sim && model.batch && batchFlow && name === batchRegime) {
        const flow = batchFlow.nodeIn.get(id);
        const mps = (flow?.read ?? 0) + (flow?.write ?? 0);
        const drainCap = model.assumption('queue.consumerDrainCap', 0.95);
        const dim = batchWindowDim(sim, model.batch, mps, plan.timeline.entry, drainCap);
        if (dim) addDims(load, [dim]);
      }
      loads.set(id, load);
      if (!isClient(node)) latency.set(id, nodeLatency(model, node, load));
    }
    return { name, rps, prop, loads, latency };
  });

  // Ceilings from the unit pass (`ceiling.beta`).
  let breaks: { rps: number; nodeId: string; dim: string } | undefined;
  let saturation: number | undefined;
  for (const id of model.nodeIds) {
    const load = unitLoads.get(id);
    const c = ceilingOf(id);
    if (typeof c.ceiling !== 'number' || !load?.binding) continue;
    if (!breaks || c.ceiling < breaks.rps)
      breaks = { rps: c.ceiling, nodeId: id, dim: load.binding.dim };
    const sat = c.saturation ?? 0;
    if (saturation === undefined || sat < saturation) saturation = sat;
  }
  const ceilings: ValidResult['ceilings'] = breaks
    ? {
        systemMaxRps: saturation ?? 'unbounded',
        breaksAtRps: breaks.rps,
        breaksAtNodeId: breaks.nodeId,
        breaksAtDimension: breaks.dim,
      }
    : { systemMaxRps: 'unbounded', breaksAtRps: 'unbounded' };
  derivations.add(
    '/ceilings/breaksAtRps',
    'ceiling.beta',
    breaks
      ? `min over nodes of ${zeroLoads ? '(0.95 − v₀) ÷ β' : '0.95 ÷ β'}; binding ${breaks.nodeId} ${breaks.dim}`
      : 'No node has a modelled ceiling',
    breaks ? { nodeId: breaks.nodeId, dimension: breaks.dim } : {},
    breaks ? breaks.rps : 'unbounded',
  );
  derivations.add(
    '/ceilings/systemMaxRps',
    'ceiling.beta',
    `min over nodes of ${zeroLoads ? '(1 − v₀) ÷ β' : '1 ÷ β'} (saturation, ρ = 1)`,
    {},
    saturation ?? 'unbounded',
  );

  // Entry admission (A§8.4): what limiters shed or hold, in entry requests/s.
  const shedding = doc.workload.allowShedding === true;
  const admission = (work: RegimeWork) => {
    let shed = 0;
    let waiting = 0;
    for (const [id, l] of work.prop.limiters) {
      const perEntry = unit.limiters.get(id)?.offered ?? 0;
      if (!(perEntry > 0)) continue;
      const excess = (l.offered - l.admitted) / perEntry;
      if (model.nodes.get(id)?.config['mode'] === 'wait') waiting += excess;
      else shed += excess;
    }
    shed = Math.min(shed, work.rps);
    waiting = Math.min(waiting, work.rps - shed);
    return { offered: work.rps, admitted: work.rps - shed - waiting, shed, waiting };
  };
  const admissionByRegime = new Map(works.map((w) => [w.name, admission(w)]));
  for (const interval of plan.timeline.entry) {
    const a = admissionByRegime.get(interval.regime);
    if (!a || !(a.offered > 0)) continue;
    interval.shedRps = clean((interval.offeredRps * a.shed) / a.offered);
    interval.admittedRps = clean(interval.offeredRps - interval.shedRps);
  }

  const regimes: Record<string, RegimeResult> = {};
  const checks: Check[] = [];
  const feasibility = doc.constraints.feasibilityMode;
  const throughputTarget = feasibility === 'healthy_only' ? 0.7 : 0.95;

  for (const work of works) {
    const r = work.name;
    const nodes: Record<string, NodeMetrics> = {};
    let worst: { id: string; util: Frac; dim: string } | undefined;
    for (const id of model.nodeIds) {
      const node = model.nodes.get(id);
      const load = work.loads.get(id);
      if (!node || !load) continue;
      const base = `/regimes/${r}/nodes/${id}`;
      const lat = work.latency.get(id);
      const health = healthOf(node, load);
      const capacity: Record<string, number> = {};
      const utilisation: Record<string, number | 'unbounded'> = {};
      for (const d of load.dims) {
        capacity[d.dim] = clean(d.capacity);
        const value = fracValue(d.util);
        utilisation[d.dim] = value === 'unbounded' ? value : clean(value);
        derivations.add(
          `${base}/capacity/${d.dim}`,
          d.formulaId,
          `capacity of ${d.dim}`,
          d.inputs,
          d.capacity,
        );
        derivations.add(
          `${base}/utilisation/${d.dim}`,
          d.formulaId,
          `${d.expression} = ${fmt(value)}`,
          d.inputs,
          value,
        );
      }
      const binding = load.binding;
      const rho: NodeMetrics['rho'] = binding ? fracValue(binding.util) : 'not_applicable';
      if (binding) {
        derivations.add(
          `${base}/rho`,
          binding.formulaId,
          `${binding.expression} = ${fmt(rho)}`,
          binding.inputs,
          rho,
        );
        const excused = shedding && node.archetype === 'limiter';
        if (!excused && (!worst || fracGreater(binding.util, worst.util)))
          worst = { id, util: binding.util, dim: binding.dim };
      }
      const c = ceilingOf(id);
      const ceiling = c.ceiling;
      const unitBinding = unitLoads.get(id)?.binding;
      derivations.add(
        `${base}/ceilingEntryRps`,
        'ceiling.beta',
        unitBinding
          ? zeroLoads
            ? `(0.95 − v₀) ÷ β = (0.95 − ${fmt(c.v0 ?? 0)}) ÷ ${fmt(c.beta ?? 0)} (β = ${unitBinding.dim} ρ per entry RPS above the schedule floor v₀)`
            : `0.95 ÷ β = 0.95 ÷ ${fmt(fracValue(unitBinding.util))} (β = ${unitBinding.dim} ρ per entry RPS)`
          : 'No modelled ceiling',
        unitBinding ? { beta: zeroLoads ? (c.beta ?? 0) : fracValue(unitBinding.util) } : {},
        ceiling,
      );
      const isSeed = node.archetype.startsWith('source');
      const flowFormula = isSeed ? 'seed.client' : 'route.split';
      derivations.add(
        `${base}/offered/readRps`,
        flowFormula,
        isSeed ? `R × share × r = ${fmt(load.read)}` : `Σ inbound reads = ${fmt(load.read)}`,
        { entryRps: work.rps },
        load.read,
      );
      derivations.add(
        `${base}/offered/writeRps`,
        flowFormula,
        isSeed
          ? `R × share × (1 − r) = ${fmt(load.write)}`
          : `Σ inbound writes = ${fmt(load.write)}`,
        { entryRps: work.rps },
        load.write,
      );
      derivations.add(
        `${base}/offered/bytesPerSec`,
        flowFormula,
        `(reads + writes) × payloadKB × 1,024 = ${fmt(load.bytes)}`,
        { payloadKB },
        load.bytes,
      );
      if (load.opsPerSec !== undefined) {
        derivations.add(
          `${base}/offered/opsPerSec`,
          'cache.ops',
          `lookups + fills + write operations = ${fmt(load.opsPerSec)}`,
          {},
          load.opsPerSec,
        );
      }
      const metrics: NodeMetrics = {
        offered: {
          readRps: clean(load.read),
          writeRps: clean(load.write),
          ...(load.opsPerSec === undefined ? {} : { opsPerSec: clean(load.opsPerSec) }),
          bytesPerSec: clean(load.bytes),
        },
        capacity,
        utilisation,
        rho: typeof rho === 'number' ? clean(rho) : rho,
        ...(binding ? { binding: binding.dim } : {}),
        health,
        model: node.latency.model,
        latencyMs: lat ? { read: finiteOr(lat.read), write: finiteOr(lat.write) } : {},
        ceilingEntryRps: ceiling,
      };
      if (load.replicas !== undefined) {
        metrics.effectiveReplicas = load.replicas;
        derivations.add(
          `${base}/effectiveReplicas`,
          node.spec.policies?.autoscaling ? 'cap.autoscale' : 'cap.pool',
          `${node.spec.policies?.autoscaling ? 'clamp(⌈λ ÷ (per-instance RPS × target)⌉, min, max)' : 'configured replicas'}${node.fault ? ', less the instances lost' : ''}`,
          { lambda: load.read + load.write },
          load.replicas,
        );
      }
      if (lat?.servers !== undefined) {
        metrics.servers = lat.servers;
        derivations.add(
          `${base}/servers`,
          'latency.erlangC',
          'c = vCPUs per instance (one per cache shard)',
          {},
          lat.servers,
        );
      }
      if (lat?.serviceMs !== undefined) {
        metrics.serviceMs = clean(lat.serviceMs);
        derivations.add(
          `${base}/serviceMs`,
          'latency.chartBase',
          'S = 1,000 × c ÷ capacity',
          {},
          lat.serviceMs,
        );
      }
      if (lat?.waitMs !== undefined && Number.isFinite(lat.waitMs)) {
        metrics.waitMs = clean(lat.waitMs);
        derivations.add(
          `${base}/waitMs`,
          'latency.erlangC',
          `W_q = C · S̄ ÷ (c(1 − ρ)) = ${fmt(lat.waitMs)}`,
          lat.inputs,
          lat.waitMs,
        );
      }
      if (lat) {
        derivations.add(
          `${base}/latencyMs/read`,
          'latency.node',
          lat.expression,
          lat.inputs,
          lat.read,
        );
        derivations.add(
          `${base}/latencyMs/write`,
          'latency.node',
          lat.expression,
          lat.inputs,
          lat.write,
        );
      }
      nodes[id] = metrics;
    }

    const edges: RegimeResult['edges'] = {};
    for (const edge of model.edges) {
      if (edge.implied) continue;
      const flow = work.prop.edges.get(edge.id);
      edges[edge.id] = {
        readRps: clean(flow?.read ?? 0),
        writeRps: clean(flow?.write ?? 0),
        bytesPerSec: clean(flow?.bytes ?? 0),
      };
      const formula =
        edge.attempts !== 1
          ? 'route.attempts'
          : edge.routing.read === 'fanout' || edge.routing.write === 'fanout'
            ? 'route.fanout'
            : 'route.split';
      derivations.add(
        `/regimes/${r}/edges/${edge.id}/readRps`,
        formula,
        `source reads × calls ${fmt(edge.calls)} × attempts ${fmt(edge.attempts)}`,
        { calls: edge.calls, attempts: edge.attempts },
        flow?.read ?? 0,
      );
      derivations.add(
        `/regimes/${r}/edges/${edge.id}/writeRps`,
        formula,
        `source writes × calls ${fmt(edge.calls)} × attempts ${fmt(edge.attempts)}${edge.itemsPerFile === 1 ? '' : ` ÷ ${fmt(edge.itemsPerFile)} items per file`}`,
        {
          calls: edge.calls,
          attempts: edge.attempts,
          ...(edge.itemsPerFile === 1 ? {} : { itemsPerFile: edge.itemsPerFile }),
        },
        flow?.write ?? 0,
      );
    }

    const latency = pathLatency(model, unit, work.latency, r, work.rps);
    for (const key of ['e2eMs', 'readMs', 'writeMs', 'hitWeightedMs'] as const) {
      derivations.add(
        `/regimes/${r}/latency/${key}`,
        'latency.path',
        key === 'hitWeightedMs'
          ? 'T_mean = L(cache) + (1 − h) × [hop + T_mean(store)]'
          : 'T(v) = L(v) + AGG of attempts × calls × (hop + T(target))',
        { criticalPathId: latency.criticalPathId ?? 'none' },
        latency[key],
      );
    }
    const queues: RegimeResult['queues'] = {};
    const asyncCompletionSec: RegimeResult['latency']['asyncCompletionSec'] = {};
    for (const sim of sims) {
      const metrics = queueMetrics(sim, r, model.asyncTargetSec);
      queues[sim.nodeId] = {
        ...metrics,
        arrivalMps: clean(metrics.arrivalMps),
        drainRateMps: clean(metrics.drainRateMps),
        peakBacklog: clean(metrics.peakBacklog),
        endBacklog: clean(metrics.endBacklog),
        departures: clean(metrics.departures),
        ...(metrics.readers === undefined
          ? {}
          : {
              readers: Object.fromEntries(
                Object.entries(metrics.readers).map(([id, reader]) => [
                  id,
                  {
                    ...reader,
                    drainRateMps: clean(reader.drainRateMps),
                    peakBacklog: clean(reader.peakBacklog),
                  },
                ]),
              ),
            }),
      };
      const stable = sim.endBacklog <= 0 || PEAK_LIKE.has(r);
      asyncCompletionSec[sim.nodeId] = PEAK_LIKE.has(r)
        ? sim.maxAgeSec
        : stable && (!Number.isFinite(sim.mu) || metrics.arrivalMps <= sim.mu)
          ? 0
          : 'unbounded';
      derivations.add(
        `/regimes/${r}/queues/${sim.nodeId}/peakBacklog`,
        'queue.fluid',
        `Q′ = max(0, Q + (m − μ)Δ) over the month; μ = ${fmt(sim.mu)}`,
        { drainRateMps: Number.isFinite(sim.mu) ? sim.mu : 'unbounded' },
        sim.peakBacklog,
      );
      derivations.add(
        `/regimes/${r}/latency/asyncCompletionSec/${sim.nodeId}`,
        'queue.age',
        'A = peak backlog ÷ μ (the oldest message waits for everything ahead of it)',
        { peakBacklog: sim.peakBacklog },
        asyncCompletionSec[sim.nodeId] ?? 0,
      );
    }
    const entry = admissionByRegime.get(r) ?? {
      offered: work.rps,
      admitted: work.rps,
      shed: 0,
      waiting: 0,
    };
    regimes[r] = {
      entryRps: {
        offered: entry.offered,
        admitted: clean(entry.admitted),
        shed: clean(entry.shed),
        waiting: clean(entry.waiting),
      },
      nodes,
      edges,
      queues,
      latency: { ...latency, asyncCompletionSec },
    };

    // Throughput check.
    const worstValue = worst ? fracValue(worst.util) : 0;
    const health = worst ? classify(worst.util) : 'healthy';
    const pass = feasibility === 'healthy_only' ? health === 'healthy' : health !== 'critical';
    checks.push({
      check: 'throughput',
      regime: r,
      status: pass ? 'PASS' : 'FAIL',
      actual: worstValue,
      target: throughputTarget,
      unit: 'ratio',
      margin: typeof worstValue === 'number' ? throughputTarget - worstValue : null,
      evidencePointer: worst
        ? `/regimes/${r}/nodes/${worst.id}/rho`
        : `/regimes/${r}/entryRps/offered`,
      ...(worst
        ? { limiting: { nodeId: worst.id, metric: worst.dim, threshold: throughputTarget } }
        : {}),
    });

    // Latency check.
    const target = doc.constraints.maxLatencyMs;
    const e2e = latency.e2eMs;
    const critical = latency.paths.find((p) => p.pathId === latency.criticalPathId);
    let slowest: { nodeId: string; ms: number } | undefined;
    for (const hop of critical?.hops ?? []) {
      const ms = hop.ms === 'unstable' ? Number.POSITIVE_INFINITY : hop.ms;
      if (!slowest || ms > slowest.ms) slowest = { nodeId: hop.nodeId, ms };
    }
    checks.push({
      check: 'latency',
      regime: r,
      status: typeof e2e === 'number' && e2e <= target ? 'PASS' : 'FAIL',
      actual: e2e,
      target,
      unit: 'ms',
      margin: typeof e2e === 'number' ? target - e2e : null,
      evidencePointer: `/regimes/${r}/latency/e2eMs`,
      ...(slowest
        ? { limiting: { nodeId: slowest.nodeId, metric: 'latencyMs', threshold: target } }
        : {}),
    });
  }

  // Cost and the budget check.
  const costOutcome = computeCost(
    model,
    bundles,
    costPeriods(model, doc, plan, regimeProps, drains.size > 0),
    payloadKB,
    doc.settings.region,
    derivations,
  );
  const budget = quantityRatio(doc.constraints.monthlyBudgetUsd);
  const budgetMicro = Number(roundHalfEven(budget.n * 1000000n, budget.d));

  let verdict: ValidResult['verdict'];
  const cost = costOutcome.cost;
  if (cost.status === 'AVAILABLE') {
    const actual = cost.totalMicroUsd;
    const budgetCheck: MeasuredCheck = {
      check: 'budget',
      status: actual <= budgetMicro ? 'PASS' : 'FAIL',
      actual,
      target: budgetMicro,
      unit: 'microUSD',
      margin: budgetMicro - actual,
      evidencePointer: '/cost/totalMicroUsd',
    };
    const all = [...(checks as MeasuredCheck[]), budgetCheck];
    verdict = {
      overall: all.some((c) => c.status === 'FAIL') ? 'INFEASIBLE' : 'FEASIBLE',
      checks: all,
    };
  } else {
    const all: Check[] = [
      ...checks,
      {
        check: 'budget',
        status: 'UNAVAILABLE',
        reason: cost.reason,
        target: budgetMicro,
        unit: 'microUSD',
      },
    ];
    verdict = {
      overall: checks.some((c) => c.status === 'FAIL') ? 'INFEASIBLE' : 'UNAVAILABLE',
      reason: cost.reason,
      checks: all,
    };
  }
  const failed = verdict.checks
    .filter((c) => c.status === 'FAIL')
    .map((c) => `${c.check}${'regime' in c && c.regime ? ` (${c.regime})` : ''}`);
  derivations.add(
    '/verdict/overall',
    'verdict.overall',
    `Any FAIL → INFEASIBLE; else any UNAVAILABLE → UNAVAILABLE; else FEASIBLE${failed.length ? `. Failed: ${failed.join(', ')}` : ''}`,
    { checks: verdict.checks.length, failed: failed.length },
    verdict.overall,
  );
  if (cost.status === 'AVAILABLE') {
    derivations.add(
      '/verdict/budget',
      'cost.tiers',
      `${usd(BigInt(cost.totalMicroUsd))} vs budget ${usd(BigInt(budgetMicro))}`,
      { budgetMicroUsd: budgetMicro },
      cost.totalMicroUsd,
    );
  }

  const assumptionsApplied = [...used.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => ({ key, value, source: 'global' as const }));

  const body = {
    valid: true as const,
    inputHash,
    versions: versionsOf(bundles),
    inputs: { workload: doc.workload, constraints: doc.constraints, settings: doc.settings },
    regimes: regimes as ValidResult['regimes'],
    ceilings,
    assumptionsApplied,
    issues,
    derivations: derivations.entries,
    timeline: plan.timeline,
  };
  const result = { ...body, cost, verdict } as Omit<ValidResult, 'resultHash'>;
  return { ...result, resultHash: hashCanonical(result) } as ValidResult;
}

/**
 * Billing periods (A§8.9): each request regime at its seconds of the month, with limiters clamped but
 * buffers unclamped (every arrival departs within the month, so per-request totals are exact), plus the
 * workload batch for its windows.
 */
function costPeriods(
  model: Model,
  doc: ArchitectureDoc,
  plan: { regimes: { name: Regime; rps: number }[]; timeline: ValidResult['timeline'] },
  regimeProps: ReadonlyMap<Regime, Propagation>,
  hasDrains: boolean,
): CostPeriod[] {
  const { readShare, payloadKB } = doc.workload;
  const seconds = secondsByRegime(plan.timeline);
  const autoscaled = model.nodeIds.some((id) => model.nodes.get(id)?.spec.policies?.autoscaling);
  const padSec = autoscaled ? model.assumption('autoscaling.peakPaddingSec', 900) : 0;
  const periods: CostPeriod[] = plan.regimes.map(({ name, rps }) => {
    const reuse = !hasDrains && !model.batch;
    const prop = reuse
      ? (regimeProps.get(name) as Propagation)
      : propagate(model, rps, readShare, payloadKB, { clampLimiters: true });
    const episodes =
      name === 'peak' ? (doc.workload.peak?.perMonth ?? 0) : name === 'surge' ? 1 : 0;
    return {
      regime: name,
      prop,
      seconds: seconds.get(name) ?? 0,
      ...(padSec > 0 && episodes > 0 ? { padSec: padSec * episodes } : {}),
    };
  });
  const batch = model.batch;
  if (batch && batch.runsPerMonth > 0 && batch.records > 0) {
    periods.push({
      regime: 'batch',
      prop: propagate(model, 0, readShare, payloadKB, { requests: false, batch: true }),
      seconds: batch.windowSec * batch.runsPerMonth,
    });
  }
  return periods;
}

/** The derivation behind one reported value, by JSON Pointer (`explain`, A§8.13). */
export function explain(result: EngineResult, pointer: string) {
  return result.valid ? result.derivations[pointer] : undefined;
}

export type { Model };
