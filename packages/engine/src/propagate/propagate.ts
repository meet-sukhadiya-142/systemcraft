import type { Workload } from '@systemcraft/domain';
import {
  CLASSES,
  num,
  type ClassName,
  type ResolvedEdge,
  type ResolvedGraph,
  type ResolvedNode,
} from '../resolve/resolve.js';

// E1-D1-05, A§8.4: offered-load propagation per class and regime. Seed request clients, visit nodes in topological
// order, apply each archetype's transfer function, then route each class once (split by weight, fan-out by share),
// applying calls per request, the class map and, on sync edges, expected attempts. Demand passes saturated nodes
// unchanged so downstream bottlenecks stay visible; only a filter, limiter, cache or buffer changes the offered flow.

export type Flow = { read: number; write: number; bytesPerSec: number };
export type RegimeFlows = {
  entry: { offered: number; admitted: number; shed: number };
  /** Load counted on each node: inbound flow, or the emitted flow for a source. */
  offered: Map<string, Flow>;
  /** Flow on each resolved edge, keyed by ResolvedEdge.key (implied R-CA edges included). */
  edges: Map<string, Flow>;
  /** Reads leaving each cache towards its backing stores (misses). */
  misses: Map<string, number>;
};

export const ZERO: Flow = { read: 0, write: 0, bytesPerSec: 0 };
const KB = 1024;

/** Routing defaults by source archetype (A§8.4 table); an explicit per-edge setting or share wins. */
function routingOf(source: ResolvedNode, edge: ResolvedEdge, cls: ClassName): 'split' | 'fanout' {
  const explicit = edge.routing[cls];
  if (explicit !== undefined) {
    return explicit;
  }
  if (edge.share[cls] !== undefined) {
    return 'fanout';
  }
  const { archetype } = source.variant;
  if (archetype === 'buffer.stream' || archetype === 'router.fanout') {
    return 'fanout';
  }
  if (archetype.startsWith('pool.')) {
    return cls === 'read' ? 'split' : 'fanout';
  }
  if (archetype.startsWith('cache.') && archetype !== 'cache.edge') {
    return cls === 'read' ? 'split' : 'fanout';
  }
  return 'split';
}

/** Normalised request-client shares (A§8.4 step 1): batch and scheduler sources never take a share of live RPS. */
export function clientShares(graph: ResolvedGraph): Map<string, number> {
  const clients = [...graph.nodes.values()].filter((node) => node.variant.archetype === 'source');
  const total = clients.reduce((sum, node) => sum + num(node.config['share'], 1), 0);
  return new Map(
    clients.map((node) => [node.id, total > 0 ? num(node.config['share'], 1) / total : 0]),
  );
}

type Outbound = { read: number; write: number; shed: number };

/** Transfer functions (A§8.4 table). Writes reaching a cache follow its write policy (A§8.5). */
function transfer(node: ResolvedNode, inbound: Flow): Outbound {
  const { archetype } = node.variant;
  const { config } = node;
  if (archetype === 'filter') {
    const pass = 1 - num(config['blockShare'], 0);
    return { read: inbound.read * pass, write: inbound.write * pass, shed: 0 };
  }
  if (archetype === 'limiter') {
    const limit = num(config['limitRps'], Number.POSITIVE_INFINITY);
    const total = inbound.read + inbound.write;
    if (total <= limit) {
      return { read: inbound.read, write: inbound.write, shed: 0 };
    }
    const admitted = limit / total;
    return { read: inbound.read * admitted, write: inbound.write * admitted, shed: total - limit };
  }
  if (archetype === 'cache.edge') {
    const origin = 1 - num(config['cacheableFraction'], 0.6) * num(config['edgeHitRatio'], 0.9);
    return { read: inbound.read * origin, write: inbound.write, shed: 0 };
  }
  if (archetype === 'cache.distributed' || archetype === 'cache.local') {
    const misses = inbound.read * (1 - num(config['hitRatio'], 0.75));
    const policy = config['writePolicy'];
    const writes =
      policy === 'write-through'
        ? inbound.write
        : policy === 'write-behind'
          ? inbound.write * num(config['coalesceFactor'], 1)
          : 0;
    return { read: misses, write: writes, shed: 0 };
  }
  if (archetype.startsWith('store.') || archetype.startsWith('sink.')) {
    return { read: 0, write: 0, shed: 0 };
  }
  // router.*, pool.*, buffer.* (departures = arrivals until the queue model, E1-D2-01) and batch stages.
  return { read: inbound.read, write: inbound.write, shed: 0 };
}

function routeClass(
  source: ResolvedNode,
  edges: readonly ResolvedEdge[],
  cls: ClassName,
  amount: number,
): Map<string, number> {
  const routed = new Map<string, number>();
  const carrying = edges.filter((edge) => edge.carries[cls]);
  const split = carrying.filter((edge) => routingOf(source, edge, cls) === 'split');
  const totalWeight = split.reduce((sum, edge) => sum + edge.weight, 0);
  for (const edge of carrying) {
    const value =
      routingOf(source, edge, cls) === 'fanout'
        ? amount * (edge.share[cls] ?? 1)
        : totalWeight > 0
          ? (amount * edge.weight) / totalWeight
          : 0;
    routed.set(edge.key, value);
  }
  return routed;
}

/** Applies calls per request, expected attempts (sync only) and the class map on one edge. */
function edgeFlow(edge: ResolvedEdge, routed: Record<ClassName, number>): Flow {
  const factor = edge.callsPerRequest * edge.attempts;
  const flow = { read: 0, write: 0 };
  for (const cls of CLASSES) {
    const amount = routed[cls] * factor;
    const mapped = edge.classMap?.[cls];
    if (mapped === undefined) {
      flow[cls] += amount;
    } else {
      for (const target of CLASSES) {
        flow[target] += amount * (mapped[target] ?? 0);
      }
    }
  }
  return { ...flow, bytesPerSec: (flow.read + flow.write) * edge.payloadKB * KB };
}

export function propagate(
  graph: ResolvedGraph,
  order: readonly string[],
  workload: Workload,
  entryRps: number,
): RegimeFlows {
  const shares = clientShares(graph);
  const offered = new Map<string, Flow>();
  const edges = new Map<string, Flow>();
  const misses = new Map<string, number>();
  let shed = 0;
  const readShare = workload.readShare;
  for (const id of order) {
    const node = graph.nodes.get(id);
    if (node === undefined) {
      continue;
    }
    const inEdges = graph.in.get(id) ?? [];
    let inbound: Flow = { ...ZERO };
    for (const edge of inEdges) {
      const flow = edges.get(edge.key) ?? ZERO;
      inbound = {
        read: inbound.read + flow.read,
        write: inbound.write + flow.write,
        bytesPerSec: inbound.bytesPerSec + flow.bytesPerSec,
      };
    }
    let out: Outbound;
    if (node.variant.archetype === 'source') {
      const share = shares.get(id) ?? 0;
      // writes = seeded − reads, so the two classes always sum to the seeded rate exactly (no 1 − r rounding).
      const seeded = entryRps * share;
      const read = seeded * readShare;
      const write = seeded - read;
      inbound = { read, write, bytesPerSec: (read + write) * workload.payloadKB * KB };
      out = { read, write, shed: 0 };
    } else if (
      node.variant.archetype === 'source.schedule' ||
      node.variant.archetype === 'source.batch'
    ) {
      // Independent schedules and batch volumes seed with the batch model (E1-D2-02), never a share of live RPS.
      out = { read: 0, write: 0, shed: 0 };
    } else {
      out = transfer(node, inbound);
    }
    shed += out.shed;
    offered.set(id, inbound);
    if (node.variant.role === 'cache') {
      misses.set(id, out.read);
    }
    const outEdges = graph.out.get(id) ?? [];
    const reads = routeClass(node, outEdges, 'read', out.read);
    const writes = routeClass(node, outEdges, 'write', out.write);
    for (const edge of outEdges) {
      edges.set(
        edge.key,
        edgeFlow(edge, { read: reads.get(edge.key) ?? 0, write: writes.get(edge.key) ?? 0 }),
      );
    }
  }
  return { entry: { offered: entryRps, admitted: entryRps - shed, shed }, offered, edges, misses };
}
