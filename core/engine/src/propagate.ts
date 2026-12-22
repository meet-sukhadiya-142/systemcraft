import type { TrafficClass } from '@systemcraft/domain';
import {
  CLASSES,
  type EdgeFlow,
  type Flow,
  type Model,
  type Propagation,
  type REdge,
  zeroFlow,
} from './model.js';

// Load propagation (module 03 ENG-05, A§8.4): one pass in Kahn order at a given entry rate. The unit pass
// (R = 1) gives β for ceilings and decides which paths are active.

const KB = 1024;

export const hitRatio = (config: Record<string, unknown>): number =>
  Number(config['hitRatio'] ?? 0);

/** Normalised client shares; validation guarantees at least one positive share. */
export function clientShares(model: Model): Map<string, number> {
  const clients = model.nodeIds.filter((id) => model.nodes.get(id)?.archetype === 'source');
  const total = clients.reduce(
    (sum, id) => sum + Number(model.nodes.get(id)?.config['share'] ?? 0),
    0,
  );
  return new Map(
    clients.map((id) => [
      id,
      total > 0 ? Number(model.nodes.get(id)?.config['share'] ?? 0) / total : 0,
    ]),
  );
}

/** What a node sends out per class, before the per-edge split (A§8.4 routing defaults). */
function outgoing(model: Model, id: string, inflow: Flow): Record<TrafficClass, number> {
  const node = model.nodes.get(id);
  if (!node || node.archetype.startsWith('store.')) return { read: 0, write: 0 };
  if (node.archetype === 'cache.distributed') {
    const policy = String(node.config['writePolicy'] ?? 'invalidate');
    const coalesce = Number(node.config['coalesceFactor'] ?? 1);
    return {
      read: inflow.read * (1 - hitRatio(node.config)),
      write:
        policy === 'write-through'
          ? inflow.write
          : policy === 'write-behind'
            ? inflow.write * coalesce
            : 0,
    };
  }
  return { read: inflow.read, write: inflow.write };
}

/** Source-side amount of each class for every out-edge: split by normalised weight, fan-out by share. */
export function routeOut(
  edges: readonly REdge[],
  amount: Record<TrafficClass, number>,
): Map<string, Record<TrafficClass, number>> {
  const result = new Map<string, Record<TrafficClass, number>>(
    edges.map((e) => [e.id, { read: 0, write: 0 }]),
  );
  for (const cls of CLASSES) {
    const carrying = edges.filter((e) => e.carries[cls]);
    const split = carrying.filter((e) => e.routing[cls] === 'split');
    const weightSum = split.reduce((sum, e) => sum + e.weight, 0);
    for (const e of carrying) {
      const slot = result.get(e.id);
      if (!slot) continue;
      slot[cls] =
        e.routing[cls] === 'split'
          ? weightSum > 0
            ? (amount[cls] * e.weight) / weightSum
            : 0
          : amount[cls] * e.share[cls];
    }
  }
  return result;
}

export function propagate(
  model: Model,
  entryRps: number,
  readShare: number,
  payloadKB: number,
): Propagation {
  const shares = clientShares(model);
  const nodeIn = new Map<string, Flow>(model.nodeIds.map((id) => [id, zeroFlow()]));
  const seeds = new Map<string, Flow>();
  const edges = new Map<string, EdgeFlow>();
  for (const [id, share] of shares) {
    const read = entryRps * share * readShare;
    const write = entryRps * share - read;
    const seed = { read, write, bytes: (read + write) * payloadKB * KB };
    seeds.set(id, seed);
    nodeIn.set(id, { ...seed });
  }

  for (const id of model.order) {
    const inflow = nodeIn.get(id) ?? zeroFlow();
    const outEdges = model.out.get(id) ?? [];
    const routed = routeOut(outEdges, outgoing(model, id, inflow));
    for (const edge of outEdges) {
      const source = routed.get(edge.id) ?? { read: 0, write: 0 };
      const factor = edge.calls * edge.attempts;
      const arriving = { read: 0, write: 0 };
      for (const cls of CLASSES) {
        const amount = source[cls] * factor;
        for (const [to, k] of Object.entries(edge.classMap[cls]) as [TrafficClass, number][]) {
          arriving[to] += amount * k;
        }
      }
      const bytes = (arriving.read + arriving.write) * edge.payloadKB * KB;
      edges.set(edge.id, { source, read: arriving.read, write: arriving.write, bytes });
      const target = nodeIn.get(edge.target);
      if (target) {
        target.read += arriving.read;
        target.write += arriving.write;
        target.bytes += bytes;
      }
    }
  }

  const cacheOps = new Map<string, { lookups: number; fills: number; writeOps: number }>();
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    if (node?.archetype !== 'cache.distributed') continue;
    const inflow = nodeIn.get(id) ?? zeroFlow();
    const policy = String(node.config['writePolicy'] ?? 'invalidate');
    const backing = (model.out.get(id) ?? []).find((e) => e.carries.read)?.target;
    const writeOps =
      policy === 'invalidate' ? (backing ? (nodeIn.get(backing)?.write ?? 0) : 0) : inflow.write;
    cacheOps.set(id, {
      lookups: inflow.read,
      fills: inflow.read * (1 - hitRatio(node.config)),
      writeOps,
    });
  }

  return { entryRps, seeds, nodeIn, edges, cacheOps };
}
