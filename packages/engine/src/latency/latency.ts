import type { PathWitness, Regime, RegimeResult } from '@systemcraft/domain';
import type { NodeCapacity } from '../capacity/capacity.js';
import type { RegimeFlows } from '../propagate/propagate.js';
import {
  CLASSES,
  num,
  type ClassName,
  type ResolvedEdge,
  type ResolvedGraph,
  type ResolvedNode,
} from '../resolve/resolve.js';
import { erlangWait } from './erlang.js';

// A§8.8 latency (the core of E1-D2-04, carried on Day 1 because every ValidResult reports latency):
//   node:  L = L_f + S_class + W_q for server pools (M/M/c, load-balanced replicas as independent queues);
//          L = L_f per admitted operation for delay components (a quota is a throughput limit, not a queueing curve).
//   path:  T_c(v) = L_c(v) + AGG over active calls e of attempts × calls × (hop + T_mapped(target)), folded from the
//          leaves in reverse topological order; AGG = max (parallel) or sum (sequential); a cache read continues on
//          its miss path whenever misses are possible; an async edge adds the dispatch hop and the enqueue only.
// The slowest active sync path per class and cache branch is a PathWitness; criticalPathId names the slowest.

export type Ms = number | 'unstable';
export type NodeLatency = {
  model: 'mmc' | 'delay';
  read: Ms;
  write: Ms;
  servers?: number;
  serviceMs?: number;
  waitMs?: number;
  /** Server-pool utilisation for the confidence label (A§8.8); absent for delay components. */
  poolRho?: number;
};

const add = (a: Ms, b: Ms): Ms => (a === 'unstable' || b === 'unstable' ? 'unstable' : a + b);
const scale = (factor: number, value: Ms): Ms =>
  value === 'unstable' ? 'unstable' : factor * value;
const slower = (a: Ms, b: Ms): boolean =>
  b === 'unstable' ? false : a === 'unstable' ? true : a > b;

export function nodeLatency(
  node: ResolvedNode,
  capacity: NodeCapacity,
  read: number,
  write: number,
): NodeLatency {
  const entry = node.latency;
  const model = entry?.model ?? node.variant.latency.model;
  let fixed = entry?.lfMs ?? node.variant.latency.lfMs;
  if (node.variant.archetype === 'sink.external') {
    fixed = num(node.config['baseLatencyMs'], fixed);
  }
  fixed += num(node.config['ioOverheadMs'], 0);
  const writeExtra =
    (entry?.lfWriteExtraMs ?? node.variant.latency.lfWriteExtraMs ?? 0) +
    (node.deployment?.writeLatencyExtraMs ?? 0);
  const pool = capacity.pool;
  if (model === 'delay' || pool === undefined) {
    return { model: 'delay', read: fixed, write: fixed + writeExtra };
  }
  let lambdas: [number, number];
  if (node.variant.archetype === 'pool.instances') {
    lambdas = [read / pool.replicas, write / pool.replicas];
  } else if (node.variant.archetype === 'cache.distributed') {
    lambdas = [pool.perGroup.read, 0];
  } else if (node.variant.archetype === 'store.primaryReplica') {
    lambdas = [pool.perGroup.read, pool.perGroup.write];
  } else {
    lambdas = [read, write];
  }
  const queue = erlangWait(pool.servers, lambdas, [pool.serviceMs.read, pool.serviceMs.write]);
  const unstable = queue.waitMs === 'unstable' || pool.baselineSaturated;
  const wait = queue.waitMs === 'unstable' ? 0 : queue.waitMs;
  // One service time when both classes share it (chart tiers); otherwise the arrival-weighted mean S̄.
  const serviceMs =
    pool.serviceMs.read === pool.serviceMs.write || lambdas[0] + lambdas[1] <= 0
      ? pool.serviceMs.read
      : (lambdas[0] * pool.serviceMs.read + lambdas[1] * pool.serviceMs.write) /
        (lambdas[0] + lambdas[1]);
  return {
    model: 'mmc',
    read: unstable ? 'unstable' : fixed + pool.serviceMs.read + wait,
    write: unstable ? 'unstable' : fixed + pool.serviceMs.write + wait + writeExtra,
    servers: pool.servers,
    serviceMs,
    ...(unstable ? {} : { waitMs: wait }),
    poolRho: queue.rho,
  };
}

type Branch = 'all' | 'hit' | 'miss';
type Chain = {
  total: Ms;
  hops: { nodeId: string; edgeId: string | null; ms: Ms; cls: ClassName }[];
};

export type PathContext = {
  graph: ResolvedGraph;
  order: readonly string[];
  flows: RegimeFlows;
  latency: Map<string, NodeLatency>;
  regime: Regime;
};

function edgeCarriesFlow(ctx: PathContext, edge: ResolvedEdge, cls: ClassName): boolean {
  const flow = ctx.flows.edges.get(edge.key);
  return edge.carries[cls] && flow !== undefined && flow.read + flow.write > 0;
}

function mappedClasses(edge: ResolvedEdge, cls: ClassName): ClassName[] {
  const mapped = edge.classMap?.[cls];
  return mapped === undefined ? [cls] : CLASSES.filter((target) => (mapped[target] ?? 0) > 0);
}

/**
 * Slowest chain from `nodeId` for class `cls`. A cache read follows its miss path unless `hitAtCache` ends it at the
 * cache (the hit branch) or misses are impossible (hit ratio 1).
 */
function chainFrom(
  ctx: PathContext,
  nodeId: string,
  cls: ClassName,
  hitAtCache: boolean,
  memo: Map<string, Chain>,
): Chain {
  const key = `${nodeId}|${cls}|${String(hitAtCache)}`;
  const known = memo.get(key);
  if (known !== undefined) {
    return known;
  }
  const node = ctx.graph.nodes.get(nodeId);
  const own = ctx.latency.get(nodeId);
  const ms: Ms = own === undefined ? 0 : cls === 'read' ? own.read : own.write;
  const hop = { nodeId, edgeId: null as string | null, ms, cls };
  const isCache = node?.variant.role === 'cache';
  const missesPossible = isCache && num(node?.config['hitRatio'], 0.75) < 1;
  const stopHere = isCache && cls === 'read' && (hitAtCache || !missesPossible);
  const sequential = node?.spec.policies?.syncCalls === 'sequential';
  let best: Chain | undefined;
  let sum: Ms = 0;
  if (!stopHere) {
    for (const edge of ctx.graph.out.get(nodeId) ?? []) {
      if (!edgeCarriesFlow(ctx, edge, cls)) {
        continue;
      }
      let delay: Ms;
      let tail: Chain;
      if (edge.mode === 'async') {
        // Async: the dispatch hop and the target's enqueue/acknowledgement only; stop before the consumer.
        const target = ctx.latency.get(edge.target);
        const ack: Ms = target === undefined ? 0 : target.write;
        tail = {
          total: ack,
          hops: [{ nodeId: edge.target, edgeId: edge.id, ms: ack, cls: 'write' }],
        };
        delay = add(edge.hopMs, ack);
      } else {
        const candidates = mappedClasses(edge, cls).map((mapped) =>
          chainFrom(ctx, edge.target, mapped, hitAtCache, memo),
        );
        tail = candidates.reduce((a, b) => (slower(b.total, a.total) ? b : a));
        delay = scale(edge.attempts * edge.callsPerRequest, add(edge.hopMs, tail.total));
        tail = {
          total: tail.total,
          hops: tail.hops.map((h, i) => (i === 0 ? { ...h, edgeId: edge.id } : h)),
        };
      }
      sum = add(sum, delay);
      const chain: Chain = { total: delay, hops: tail.hops };
      if (best === undefined || slower(chain.total, best.total)) {
        best = chain;
      }
    }
  }
  const children: Ms = best === undefined ? 0 : sequential ? sum : best.total;
  const result: Chain = { total: add(ms, children), hops: [hop, ...(best?.hops ?? [])] };
  memo.set(key, result);
  return result;
}

/** Mean read latency with the hit ratio applied at caches: T_mean = L(cache) + (1 − h) × [hop + T_mean(store)]. */
function meanFrom(ctx: PathContext, nodeId: string, memo: Map<string, Ms>): Ms {
  const known = memo.get(nodeId);
  if (known !== undefined) {
    return known;
  }
  const node = ctx.graph.nodes.get(nodeId);
  const own = ctx.latency.get(nodeId)?.read ?? 0;
  const isCache = node?.variant.role === 'cache';
  const missShare = isCache ? 1 - num(node?.config['hitRatio'], 0.75) : 1;
  const sequential = node?.spec.policies?.syncCalls === 'sequential';
  let children: Ms = 0;
  for (const edge of ctx.graph.out.get(nodeId) ?? []) {
    if (!edgeCarriesFlow(ctx, edge, 'read')) {
      continue;
    }
    const tail: Ms =
      edge.mode === 'async'
        ? add(edge.hopMs, ctx.latency.get(edge.target)?.write ?? 0)
        : scale(
            edge.attempts * edge.callsPerRequest,
            add(edge.hopMs, meanFrom(ctx, edge.target, memo)),
          );
    children = sequential ? add(children, tail) : slower(tail, children) ? tail : children;
  }
  const result = isCache && missShare === 0 ? own : add(own, scale(missShare, children));
  memo.set(nodeId, result);
  return result;
}

function witness(
  ctx: PathContext,
  pathId: string,
  cls: ClassName,
  branch: Branch,
  active: boolean,
  chain: Chain,
): PathWitness {
  return {
    pathId,
    class: cls,
    branch,
    active,
    nodeIds: chain.hops.map((hop) => hop.nodeId),
    edgeIds: chain.hops.flatMap((hop, index) =>
      index === 0 || hop.edgeId === null ? [] : [hop.edgeId],
    ),
    totalMs: chain.total,
    hops: chain.hops.map((hop, index) => ({
      nodeId: hop.nodeId,
      edgeId: index === 0 ? null : hop.edgeId,
      ms: hop.ms,
      pointer: `/regimes/${ctx.regime}/nodes/${hop.nodeId}/latencyMs/${hop.cls}`,
    })),
  };
}

/** Entry hops: the first non-client node reached from each request client over an edge with flow (A§8.8). */
function entries(ctx: PathContext): { edge: ResolvedEdge }[] {
  const result: { edge: ResolvedEdge }[] = [];
  for (const node of ctx.graph.nodes.values()) {
    if (node.variant.archetype !== 'source') {
      continue;
    }
    for (const edge of ctx.graph.out.get(node.id) ?? []) {
      const flow = ctx.flows.edges.get(edge.key);
      if (flow !== undefined && flow.read + flow.write > 0) {
        result.push({ edge });
      }
    }
  }
  return result;
}

/** An async entry edge stops at dispatch: the enqueue (write) latency of its target (A§8.8). */
function enqueueAt(ctx: PathContext, edge: ResolvedEdge): Chain {
  const ms = ctx.latency.get(edge.target)?.write ?? 0;
  return { total: ms, hops: [{ nodeId: edge.target, edgeId: null, ms, cls: 'write' }] };
}

export function pathLatency(ctx: PathContext): RegimeResult['latency'] {
  const memo = new Map<string, Chain>();
  const meanMemo = new Map<string, Ms>();
  const starts = entries(ctx);
  const slowest = (cls: ClassName, hit: boolean): Chain | undefined => {
    let best: Chain | undefined;
    for (const { edge } of starts) {
      if (!edge.carries[cls]) {
        continue;
      }
      const chain =
        edge.mode === 'async' ? enqueueAt(ctx, edge) : chainFrom(ctx, edge.target, cls, hit, memo);
      if (best === undefined || slower(chain.total, best.total)) {
        best = chain;
      }
    }
    return best;
  };
  const hasFlow = (cls: ClassName) =>
    starts.some(({ edge }) => {
      const flow = ctx.flows.edges.get(edge.key);
      return edge.carries[cls] && flow !== undefined && flow[cls] > 0;
    });
  const paths: PathWitness[] = [];
  const readMiss = slowest('read', false);
  const readHit = slowest('read', true);
  const write = slowest('write', false);
  const readActive = hasFlow('read');
  const writeActive = hasFlow('write');
  const passesCache = (chain: Chain | undefined) =>
    chain?.hops.some((hop) => ctx.graph.nodes.get(hop.nodeId)?.variant.role === 'cache') ?? false;
  const throughCache = passesCache(readMiss) || passesCache(readHit);
  if (readMiss !== undefined && readHit !== undefined && throughCache) {
    const missesPossible = readMiss.hops.length > readHit.hops.length;
    paths.push(witness(ctx, 'read:hit', 'read', 'hit', readActive, readHit));
    paths.push(witness(ctx, 'read:miss', 'read', 'miss', readActive && missesPossible, readMiss));
  } else if (readMiss !== undefined) {
    paths.push(witness(ctx, 'read', 'read', 'all', readActive, readMiss));
  }
  if (write !== undefined) {
    paths.push(witness(ctx, 'write', 'write', 'all', writeActive, write));
  }
  const active = paths.filter((path) => path.active);
  let critical: PathWitness | undefined;
  for (const path of active) {
    if (critical === undefined || slower(path.totalMs, critical.totalMs)) {
      critical = path;
    }
  }
  const slowestOf = (cls: ClassName): Ms => {
    let result: Ms = 0;
    for (const path of active) {
      if (path.class === cls && slower(path.totalMs, result)) {
        result = path.totalMs;
      }
    }
    return result;
  };
  let hitWeighted: Ms = 0;
  if (readActive) {
    for (const { edge } of starts) {
      if (edge.carries.read && edge.mode === 'sync') {
        const mean = meanFrom(ctx, edge.target, meanMemo);
        if (slower(mean, hitWeighted)) {
          hitWeighted = mean;
        }
      }
    }
  }
  let worstPool = 0;
  for (const nodeId of critical?.nodeIds ?? []) {
    const rho = ctx.latency.get(nodeId)?.poolRho;
    if (rho !== undefined && rho > worstPool) {
      worstPool = rho;
    }
  }
  return {
    e2eMs: critical?.totalMs ?? 0,
    readMs: slowestOf('read'),
    writeMs: slowestOf('write'),
    hitWeightedMs: hitWeighted,
    confidence: worstPool < 0.7 ? 'high' : worstPool <= 0.85 ? 'medium' : 'low',
    criticalPath: critical?.nodeIds ?? [],
    paths,
    criticalPathId: critical?.pathId ?? null,
    asyncCompletionSec: {},
  };
}
