import {
  canonicalJson,
  sha256Hex,
  type Bundles,
  type EngineInput,
  type EngineResult,
  type NodeMetrics,
  type Regime,
  type RegimeResult,
  type ValidResult,
} from '@systemcraft/domain';
import { canonicalise, effectiveScenario } from './canonical/canonicalise.js';
import { firstNonFinite, numericRangeIssue } from './canonical/numeric.js';
import { capacityOf, rhoOf, type NodeCapacity } from './capacity/capacity.js';
import { costOf } from './cost/cost.js';
import { topologicalOrder } from './graph/order.js';
import { nodeLatency, pathLatency, type NodeLatency } from './latency/latency.js';
import { propagate, type RegimeFlows } from './propagate/propagate.js';
import { scheduleOf, SECONDS_PER_MONTH } from './regimes/regimes.js';
import { resolveGraph, type ResolvedGraph } from './resolve/resolve.js';
import { validate } from './validate/validate.js';
import { verdictOf } from './verdict/verdict.js';
import { ENGINE_VERSION } from './version.js';

// CONTRACTS §8 evaluate(input, bundles): EngineResult, pure (A§8.1). Stages: numeric guard → validate (V1–V11) →
// canonicalise → resolve → per regime: propagate, capacity and health, node and path latency → cost status → verdict
// → assemble → resultHash. Ceilings ("Breaks at", E1-D3-02) are reported as 'unresolved' and derivations
// (E1-D3-03) are empty until those stages land: no number is reported that was not computed.

function nodeMetrics(
  graph: ResolvedGraph,
  flows: RegimeFlows,
  capacity: Map<string, NodeCapacity>,
  latency: Map<string, NodeLatency>,
): Record<string, NodeMetrics> {
  const nodes: Record<string, NodeMetrics> = {};
  for (const node of graph.nodes.values()) {
    const flow = flows.offered.get(node.id) ?? { read: 0, write: 0, bytesPerSec: 0 };
    const cap = capacity.get(node.id);
    const lat = latency.get(node.id);
    if (cap === undefined || lat === undefined) {
      continue;
    }
    const utilisation: Record<string, number | 'unbounded'> = {};
    const capacities: Record<string, number> = {};
    for (const dimension of cap.dimensions) {
      utilisation[dimension.name] =
        dimension.ratio.capacity > 0
          ? dimension.ratio.demand / dimension.ratio.capacity
          : dimension.ratio.demand > 0
            ? 'unbounded'
            : 0;
      capacities[dimension.name] = dimension.capacity;
    }
    const hasRead = flow.read > 0 || node.variant.archetype !== 'source';
    const latencyMs: NodeMetrics['latencyMs'] =
      node.variant.archetype === 'source'
        ? {}
        : node.variant.role === 'cache'
          ? { read: lat.read, ...(flow.write > 0 ? { write: lat.write } : {}) }
          : { ...(hasRead ? { read: lat.read } : {}), write: lat.write };
    nodes[node.id] = {
      offered: {
        readRps: flow.read,
        writeRps: flow.write,
        ...(cap.opsPerSec === undefined ? {} : { opsPerSec: cap.opsPerSec }),
        bytesPerSec: flow.bytesPerSec,
      },
      capacity: cap.reportedCapacity ?? capacities,
      utilisation,
      rho: rhoOf(cap),
      ...(cap.binding === undefined ? {} : { binding: cap.binding.name }),
      health: cap.health,
      model: lat.model,
      ...(lat.servers === undefined ? {} : { servers: lat.servers }),
      ...(lat.serviceMs === undefined ? {} : { serviceMs: lat.serviceMs }),
      ...(lat.waitMs === undefined ? {} : { waitMs: lat.waitMs }),
      latencyMs,
      ...(cap.effectiveReplicas === undefined ? {} : { effectiveReplicas: cap.effectiveReplicas }),
      ceilingEntryRps: cap.binding === undefined ? 'unbounded' : 'unresolved',
    };
  }
  return nodes;
}

function assumptionsApplied(
  input: EngineInput,
  graph: ResolvedGraph,
  bundles: Bundles,
): ValidResult['assumptionsApplied'] {
  const applied: ValidResult['assumptionsApplied'] = [];
  const valueOf = (key: string) =>
    bundles.assumptions.entries.find((entry) => entry.key === key)?.value;
  const add = (key: string) => {
    const value = valueOf(key);
    if (value !== undefined && !applied.some((entry) => entry.key === key)) {
      applied.push({ key, value, source: 'global' });
    }
  };
  if (input.doc.edges.some((edge) => edge.hopLatencyMs === undefined)) add('edge.hopLatencyMs');
  if (input.doc.workload.asyncTargetSec === undefined) add('workload.asyncTargetSec');
  for (const node of graph.nodes.values()) {
    if (
      node.variant.archetype === 'pool.instances' &&
      node.spec.config['cpuMsPerRequest'] === undefined
    )
      add('compute.cpuMsPerRequest');
    if (node.variant.role === 'cache' && node.spec.config['hitRatio'] === undefined)
      add('cache.hitRatio');
  }
  return applied.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** "Breaks at" is E1-D3-02: until then both ceilings are labelled unresolved, never a guessed number (A§8.11). */
const UNRESOLVED_CEILINGS: ValidResult['ceilings'] = {
  systemMaxRps: 'unresolved',
  breaksAtRps: 'unresolved',
};

export function evaluate(input: EngineInput, bundles: Bundles): EngineResult {
  const nonFinite = firstNonFinite(input.doc);
  if (nonFinite !== null) {
    return { valid: false, issues: [numericRangeIssue(nonFinite)] };
  }
  if (input.scenario?.kind === 'whatif') {
    // The five failure overrides arrive with E1-D4-06; the server rejects what-if requests until then.
    throw new Error('What-if scenarios are not supported by this engine version (E1-D4-06)');
  }
  const issues = validate(input.doc, bundles);
  if (issues.some((item) => item.severity === 'error')) {
    return { valid: false, issues };
  }
  const { inputHash } = canonicalise(input, bundles);
  const scenario = effectiveScenario(input.scenario);
  const graph = resolveGraph(input.doc, bundles);
  const { order } = topologicalOrder(graph);
  const schedule = scheduleOf(input.doc.workload, scenario);
  const regimes: Partial<Record<Regime, RegimeResult>> = {};
  const states: { regime: Regime; result: RegimeResult; capacity: Map<string, NodeCapacity> }[] =
    [];
  for (const { regime, entryRps } of schedule.regimes) {
    const flows = propagate(graph, order, input.doc.workload, entryRps);
    const capacity = capacityOf(graph, flows);
    const latency = new Map<string, NodeLatency>();
    for (const node of graph.nodes.values()) {
      const flow = flows.offered.get(node.id) ?? { read: 0, write: 0, bytesPerSec: 0 };
      const cap = capacity.get(node.id);
      if (cap !== undefined) {
        latency.set(node.id, nodeLatency(node, cap, flow.read, flow.write));
      }
    }
    const edges: RegimeResult['edges'] = {};
    for (const edge of graph.edges) {
      const flow = flows.edges.get(edge.key);
      if (edge.id !== null && flow !== undefined) {
        edges[edge.id] = {
          readRps: flow.read,
          writeRps: flow.write,
          bytesPerSec: flow.bytesPerSec,
        };
      }
    }
    const result: RegimeResult = {
      entryRps: { ...flows.entry, waiting: 0 },
      nodes: nodeMetrics(graph, flows, capacity, latency),
      edges,
      queues: {},
      latency: pathLatency({ graph, order, flows, latency, regime }),
    };
    regimes[regime] = result;
    states.push({ regime, result, capacity });
  }
  const baseline = regimes.baseline;
  if (baseline === undefined) {
    throw new Error('The schedule always has a baseline regime');
  }
  const rates = new Map(schedule.regimes.map((rate) => [rate.regime, rate.entryRps]));
  const entryShed = new Map(states.map((state) => [state.regime, state.result.entryRps.shed]));
  const costAndVerdict = verdictOf(states, input.doc.constraints, costOf(graph, bundles));
  const surge =
    scenario?.kind === 'surge' && scenario.mode === 'sustained' ? scenario.multiplier : 1;
  const body = {
    valid: true as const,
    inputHash,
    versions: {
      engine: ENGINE_VERSION,
      catalog: bundles.catalog.version,
      pricingSnapshot: bundles.pricing.snapshotId,
      assumptions: bundles.assumptions.version,
    },
    inputs: {
      workload: { ...input.doc.workload, rps: input.doc.workload.rps * surge },
      constraints: input.doc.constraints,
      settings: input.doc.settings,
    },
    regimes: { ...regimes, baseline },
    ceilings: UNRESOLVED_CEILINGS,
    assumptionsApplied: assumptionsApplied(input, graph, bundles),
    issues,
    derivations: {},
    timeline: {
      horizonSec: SECONDS_PER_MONTH,
      peakEverySec: schedule.peakEverySec,
      recoveryOverlapsNextPeak: false,
      entry: schedule.intervals.map((interval) => {
        const offered = rates.get(interval.regime) ?? 0;
        const shed = entryShed.get(interval.regime) ?? 0;
        return { ...interval, offeredRps: offered, admittedRps: offered - shed, shedRps: shed };
      }),
      queues: {},
    },
    ...costAndVerdict,
  };
  const resultHash = sha256Hex(canonicalJson(body));
  const result: ValidResult = { ...body, resultHash };
  return result;
}
