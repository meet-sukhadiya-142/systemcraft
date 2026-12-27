import type { PathWitness, Regime, TrafficClass } from '@systemcraft/domain';
import type { NodeLatency } from './capacity.js';
import { hitRatio } from './propagate.js';
import type { Model, Propagation, REdge } from './model.js';
import { finiteOr } from './numeric.js';

// Path latency (module 03 ENG-07, A§8.8 D-15): T_c(v) = L_c(v) + AGG over active calls of
// attempts × calls × (hop + T_mapped(target)), in reverse topological order with memoisation. Edge activity
// comes from the unit pass, so it never depends on the regime's rate.

type Mode = 'miss' | 'hit' | 'mean';

interface Step {
  ms: number;
  /** The child that decides `ms` (for the witness), if any. */
  next?: { edge: REdge; cls: TrafficClass; handOff?: true };
}

/** What a caller waits for on an asynchronous connection: a queue, stream or topic that has to accept the message. */
const accepts = (model: Model, edge: REdge): boolean => {
  const [source, target] = [model.nodes.get(edge.source), model.nodes.get(edge.target)];
  // A store sends its changes on by itself: whoever wrote to it has its answer already.
  return source?.role !== 'store' && (target?.role === 'buffer' || target?.role === 'fanout');
};

export interface PathLatency {
  e2eMs: number | 'unstable';
  readMs: number | 'unstable';
  writeMs: number | 'unstable';
  hitWeightedMs: number | 'unstable';
  confidence: 'high' | 'medium' | 'low';
  criticalPath: string[];
  paths: PathWitness[];
  criticalPathId: string | null;
}

export function pathLatency(
  model: Model,
  unit: Propagation,
  latency: ReadonlyMap<string, NodeLatency>,
  regime: Regime,
  offered: number,
): PathLatency {
  const memo = new Map<string, Step>();
  const flows = (edge: REdge, cls: TrafficClass): boolean =>
    (unit.edges.get(edge.id)?.source[cls] ?? 0) > 0;
  const nodeL = (id: string, cls: TrafficClass): number => {
    const l = latency.get(id);
    return l ? l[cls] : 0;
  };

  function mapped(edge: REdge, cls: TrafficClass, mode: Mode): { ms: number; cls: TrafficClass } {
    let best: { ms: number; cls: TrafficClass } = { ms: 0, cls };
    let first = true;
    for (const [to, k] of Object.entries(edge.classMap[cls]) as [TrafficClass, number][]) {
      if (!(k > 0)) continue;
      const t = T(edge.target, to, mode).ms;
      if (first || t > best.ms) best = { ms: t, cls: to };
      first = false;
    }
    return best;
  }

  /** The slowest class a message arrives as, and how long the target takes to accept it: nothing behind it counts. */
  function accepted(edge: REdge, cls: TrafficClass): { ms: number; cls: TrafficClass } {
    let best: { ms: number; cls: TrafficClass } | undefined;
    for (const [to, k] of Object.entries(edge.classMap[cls]) as [TrafficClass, number][]) {
      if (!(k > 0)) continue;
      const ms = nodeL(edge.target, to);
      if (!best || ms > best.ms) best = { ms, cls: to };
    }
    return best ?? { ms: 0, cls };
  }

  function delay(edge: REdge, cls: TrafficClass, mode: Mode): { ms: number; cls: TrafficClass } {
    const factor = edge.attempts * edge.calls;
    if (edge.mode === 'async') {
      const own = accepts(model, edge) ? accepted(edge, cls).ms : 0;
      return { ms: factor * (edge.hopMs + own), cls };
    }
    const child = mapped(edge, cls, mode);
    return { ms: factor * (edge.hopMs + child.ms), cls: child.cls };
  }

  function T(id: string, cls: TrafficClass, mode: Mode): Step {
    const key = `${mode}|${cls}|${id}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const node = model.nodes.get(id);
    const own = nodeL(id, cls);
    const outEdges = model.out.get(id) ?? [];
    let step: Step = { ms: own };
    if (node?.archetype === 'cache.distributed' && cls === 'read') {
      const backing = outEdges.filter((e) => e.carries.read);
      if (mode === 'hit' || backing.length === 0) {
        step = { ms: own };
      } else {
        const h = hitRatio(node.config);
        let best: Step = { ms: 0 };
        for (const e of backing) {
          const d = delay(e, cls, mode);
          if (best.next === undefined || d.ms > best.ms)
            best = { ms: d.ms, next: { edge: e, cls } };
        }
        step =
          mode === 'mean'
            ? { ms: own + (1 - h) * best.ms, next: best.next }
            : { ms: own + best.ms, next: best.next };
      }
    } else {
      const active = outEdges.filter((e) => flows(e, cls));
      let maxSplit: Step | undefined;
      let maxAll: Step | undefined;
      let fanoutSum = 0;
      for (const e of active) {
        const d = delay(e, cls, mode);
        const candidate: Step = {
          ms: d.ms,
          next:
            e.mode === 'sync'
              ? { edge: e, cls }
              : accepts(model, e)
                ? { edge: e, cls, handOff: true }
                : undefined,
        };
        if (!maxAll || d.ms > maxAll.ms) maxAll = candidate;
        if (e.routing[cls] === 'split') {
          if (!maxSplit || d.ms > maxSplit.ms) maxSplit = candidate;
        } else {
          fanoutSum += d.ms;
        }
      }
      if (maxAll) {
        const agg = node?.syncCalls === 'sequential' ? (maxSplit?.ms ?? 0) + fanoutSum : maxAll.ms;
        step = { ms: own + agg, next: maxAll.next };
      }
    }
    memo.set(key, step);
    return step;
  }

  const shares = model.nodeIds.filter(
    (id) =>
      model.nodes.get(id)?.archetype === 'source' &&
      (unit.seeds.get(id)?.read ?? 0) + (unit.seeds.get(id)?.write ?? 0) > 0,
  );

  function witness(
    pathId: string,
    cls: TrafficClass,
    branch: PathWitness['branch'],
    mode: Mode,
  ): PathWitness {
    let rootStep: Step | undefined;
    for (const id of shares) {
      if ((unit.seeds.get(id)?.[cls] ?? 0) <= 0) continue;
      const s = T(id, cls, mode);
      if (!rootStep || s.ms > rootStep.ms) rootStep = s;
    }
    const nodeIds: string[] = [];
    const edgeIds: string[] = [];
    const hops: PathWitness['hops'] = [];
    let active = offered > 0 && rootStep?.next !== undefined;
    let current = rootStep;
    let currentCls = cls;
    let multiplier = 1;
    while (current?.next) {
      const { edge, handOff } = current.next;
      if ((unit.edges.get(edge.id)?.source[currentCls] ?? 0) <= 0) active = false;
      multiplier *= edge.attempts * edge.calls;
      currentCls = (handOff ? accepted(edge, currentCls) : mapped(edge, currentCls, mode)).cls;
      const targetNode = model.nodes.get(edge.target);
      if (!edge.implied) edgeIds.push(edge.id);
      nodeIds.push(edge.target);
      hops.push({
        nodeId: edge.target,
        edgeId: edge.implied ? null : edge.id,
        ms: finiteOr(multiplier * (edge.hopMs + nodeL(edge.target, currentCls))),
        pointer: `/regimes/${regime}/nodes/${edge.target}/latencyMs/${currentCls}`,
      });
      if (handOff) break;
      if (
        mode === 'hit' &&
        targetNode?.archetype === 'cache.distributed' &&
        currentCls === 'read'
      ) {
        if (!(hitRatio(targetNode.config) > 0)) active = false;
        break;
      }
      current = T(edge.target, currentCls, mode);
    }
    return {
      pathId,
      class: cls,
      branch,
      active,
      nodeIds,
      edgeIds,
      totalMs: finiteOr(rootStep?.ms ?? 0),
      hops,
    };
  }

  const paths: PathWitness[] = [];
  const miss = witness('read:miss', 'read', 'miss', 'miss');
  const viaCache = miss.nodeIds.some(
    (id) => model.nodes.get(id)?.archetype === 'cache.distributed',
  );
  if (viaCache) {
    paths.push(miss, witness('read:hit', 'read', 'hit', 'hit'));
  } else {
    paths.push({ ...miss, pathId: 'read', branch: 'all' });
  }
  paths.push(witness('write', 'write', 'all', 'miss'));

  const value = (p: PathWitness): number =>
    p.totalMs === 'unstable' ? Number.POSITIVE_INFINITY : p.totalMs;
  let critical: PathWitness | undefined;
  for (const p of paths) if (p.active && (!critical || value(p) > value(critical))) critical = p;
  const maxOf = (list: PathWitness[]): number | 'unstable' => {
    let best = 0;
    for (const p of list) if (p.active) best = Math.max(best, value(p));
    return finiteOr(best);
  };

  let meanRead = 0;
  if (paths.some((p) => p.class === 'read' && p.active)) {
    for (const id of shares) {
      if ((unit.seeds.get(id)?.read ?? 0) > 0)
        meanRead = Math.max(meanRead, T(id, 'read', 'mean').ms);
    }
  }

  let worst = 0;
  for (const id of critical?.nodeIds ?? []) {
    const rho = latency.get(id)?.rhoService;
    if (rho !== undefined) worst = Math.max(worst, rho);
  }
  if (critical?.totalMs === 'unstable') worst = 1;

  return {
    e2eMs: critical ? critical.totalMs : 0,
    readMs: maxOf(paths.filter((p) => p.class === 'read')),
    writeMs: maxOf(paths.filter((p) => p.class === 'write')),
    hitWeightedMs: finiteOr(meanRead),
    confidence: worst < 0.7 ? 'high' : worst <= 0.85 ? 'medium' : 'low',
    criticalPath: critical ? [...critical.nodeIds] : [],
    paths,
    criticalPathId: critical ? critical.pathId : null,
  };
}
