import { NumericRangeError, quantityRatio, roundHalfEven } from '@systemcraft/catalog';
import {
  type ArchitectureDoc,
  type Bundles,
  CanonicalJsonError,
  canonicalJson,
  type Ceiling,
  type Check,
  engineInputSchema,
  type EngineResult,
  hashCanonical,
  ISSUE_CODE_PARAM,
  type Issue,
  type MeasuredCheck,
  type NodeMetrics,
  type Regime,
  type RegimeResult,
  type ScenarioSpec,
  sha256Hex,
  toPointer,
  type ValidResult,
} from '@systemcraft/domain';
import { healthOf, type NodeLatency, type NodeLoad, nodeLatency, nodeLoad } from './capacity.js';
import { computeCost, usd } from './cost.js';
import { Derivations } from './derive.js';
import type { Model, Propagation } from './model.js';
import { classify, type Frac, fracGreater, fracValue, finiteOr, fmt, clean } from './numeric.js';
import { pathLatency } from './paths.js';
import { propagate } from './propagate.js';
import { planRegimes, secondsByRegime } from './regimes.js';
import { validateAndResolve } from './validate.js';

export const ENGINE_VERSION = '0.1.0';

/**
 * The canonical engine input (A§8.2): nodes sorted by ID with the resolved tier and defaults merged into
 * config, edges sorted by ID; labels, names, layout and groups never reach the hash.
 */
export function canonicalise(
  doc: ArchitectureDoc,
  scenario: ScenarioSpec | undefined,
  bundles: Bundles,
): unknown {
  const byId = <T extends { id: string }>(list: readonly T[]): T[] =>
    [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    nodes: byId(doc.nodes).map((node) => {
      const variant = bundles.catalog.variants.find((v) => v.id === node.variant);
      const tier = node.tier ?? variant?.defaultTier;
      return {
        id: node.id,
        type: node.type,
        variant: node.variant,
        ...(tier === undefined ? {} : { tier }),
        config: { ...(variant?.defaults ?? {}), ...node.config },
        ...(node.policies === undefined ? {} : { policies: node.policies }),
      };
    }),
    edges: byId(doc.edges),
    workload: doc.workload,
    constraints: doc.constraints,
    settings: doc.settings,
    ...(scenario === undefined ? {} : { scenario }),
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

function nodeCeiling(load: NodeLoad | undefined): { ceiling: Ceiling; util?: Frac } {
  const b = load?.binding;
  if (!b || b.util.num <= 0) return { ceiling: 'unbounded' };
  if (b.util.den <= 0) return { ceiling: 0, util: b.util };
  return { ceiling: (0.95 * b.util.den) / b.util.num, util: b.util };
}

/** Evaluates one architecture deterministically (module 03): pure, total, never throws on user input. */
export function evaluate(input: unknown, bundles: Bundles): EngineResult {
  const parsed = engineInputSchema.safeParse(input);
  if (!parsed.success) return invalid(schemaIssues(parsed.error));
  try {
    return run(parsed.data.doc, parsed.data.scenario, bundles);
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
    const validated = validateAndResolve(parsed.data.doc, bundles, assumption, new Map());
    if (!validated.model) return validated.issues;
    const plan = planRegimes(parsed.data.doc, parsed.data.scenario);
    return 'code' in plan ? [...validated.issues, plan] : validated.issues;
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

  const canonical = canonicalise(doc, scenario, bundles);
  const inputHash = inputHashOf(canonical, bundles);
  const { readShare, payloadKB } = doc.workload;
  const derivations = new Derivations();
  const unit = propagate(model, 1, readShare, payloadKB);
  const unitLoads = new Map(
    model.nodeIds.map((id) => [id, nodeLoad(model, model.nodes.get(id) as never, unit)]),
  );

  const works: RegimeWork[] = plan.regimes.map(({ name, rps }) => {
    const prop = propagate(model, rps, readShare, payloadKB);
    const loads = new Map<string, NodeLoad>();
    const latency = new Map<string, NodeLatency>();
    for (const id of model.nodeIds) {
      const node = model.nodes.get(id);
      if (!node) continue;
      const load = nodeLoad(model, node, prop);
      loads.set(id, load);
      if (node.archetype !== 'source') latency.set(id, nodeLatency(model, node, load));
    }
    return { name, rps, prop, loads, latency };
  });

  // Ceilings from the unit pass (`ceiling.beta`).
  let breaks: { rps: number; nodeId: string; dim: string } | undefined;
  let saturation: number | undefined;
  for (const id of model.nodeIds) {
    const load = unitLoads.get(id);
    const { ceiling } = nodeCeiling(load);
    if (typeof ceiling !== 'number' || !load?.binding) continue;
    const sat =
      load.binding.util.num > 0 && load.binding.util.den > 0
        ? load.binding.util.den / load.binding.util.num
        : 0;
    if (!breaks || ceiling < breaks.rps)
      breaks = { rps: ceiling, nodeId: id, dim: load.binding.dim };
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
      ? `min over nodes of 0.95 ÷ β; binding ${breaks.nodeId} ${breaks.dim}`
      : 'No node has a modelled ceiling',
    breaks ? { nodeId: breaks.nodeId, dimension: breaks.dim } : {},
    breaks ? breaks.rps : 'unbounded',
  );
  derivations.add(
    '/ceilings/systemMaxRps',
    'ceiling.beta',
    'min over nodes of 1 ÷ β (saturation, ρ = 1)',
    {},
    saturation ?? 'unbounded',
  );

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
        if (!worst || fracGreater(binding.util, worst.util))
          worst = { id, util: binding.util, dim: binding.dim };
      }
      const { ceiling } = nodeCeiling(unitLoads.get(id));
      const unitBinding = unitLoads.get(id)?.binding;
      derivations.add(
        `${base}/ceilingEntryRps`,
        'ceiling.beta',
        unitBinding
          ? `0.95 ÷ β = 0.95 ÷ ${fmt(fracValue(unitBinding.util))} (β = ${unitBinding.dim} ρ per entry RPS)`
          : 'No modelled ceiling',
        unitBinding ? { beta: fracValue(unitBinding.util) } : {},
        ceiling,
      );
      const isSeed = node.archetype === 'source';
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
        `source writes × calls ${fmt(edge.calls)} × attempts ${fmt(edge.attempts)}`,
        { calls: edge.calls, attempts: edge.attempts },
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
    regimes[r] = {
      entryRps: { offered: work.rps, admitted: work.rps, shed: 0, waiting: 0 },
      nodes,
      edges,
      queues: {},
      latency: { ...latency, asyncCompletionSec: {} },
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
  const props = new Map(works.map((w) => [w.name, w.prop]));
  const costOutcome = computeCost(
    model,
    bundles,
    props,
    secondsByRegime(plan.timeline),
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
    issues: validated.issues,
    derivations: derivations.entries,
    timeline: plan.timeline,
  };
  const result = { ...body, cost, verdict } as Omit<ValidResult, 'resultHash'>;
  return { ...result, resultHash: hashCanonical(result) } as ValidResult;
}

/** The derivation behind one reported value, by JSON Pointer (`explain`, A§8.13). */
export function explain(result: EngineResult, pointer: string) {
  return result.valid ? result.derivations[pointer] : undefined;
}

export type { Model };
