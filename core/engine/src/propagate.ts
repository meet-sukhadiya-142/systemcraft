import type { TrafficClass } from '@systemcraft/domain';
import {
  CLASSES,
  type EdgeFlow,
  type Flow,
  isClient,
  type Model,
  type Propagation,
  type REdge,
  zeroFlow,
} from './model.js';

// Load propagation (module 03 ENG-05, A§8.4): one pass in Kahn order at a given entry rate. The unit pass
// (R = 1) gives β for ceilings and decides which paths are active.

const KB = 1024;
const FIREHOSE_FLUSH_BYTES = 5 * 1048576;

export interface PropagateOptions {
  /** Unit or zero pass for ceilings: no clamps, autoscaled pools at their maximum. */
  unit?: boolean;
  /** Limiters admit min(λ, limit); the rest is shed or waits (regime and cost passes). */
  clampLimiters?: boolean;
  /**
   * Drain rates μ by queue, or by connection for the readers of a stream: each passes on min(arrivals, μ) (regime
   * passes, A§8.6).
   */
  drain?: ReadonlyMap<string, number>;
  /** Queues and stream readers clearing a backlog: they pass on μ (the recovery regime). */
  forceDrain?: ReadonlySet<string>;
  /** Adds the workload batch flows (V ÷ W records/s, or files ÷ W per file edge). */
  batch?: boolean;
  /** Seeds clients and schedules; false for the batch-only cost pass. */
  requests?: boolean;
}

const cfg = (config: Record<string, unknown>, key: string, fallback: number): number => {
  const value = config[key];
  return typeof value === 'number' ? value : fallback;
};

export const hitRatio = (config: Record<string, unknown>): number =>
  Number(config['hitRatio'] ?? 0);

/** Normalised client shares; validation guarantees at least one positive share. */
export function clientShares(model: Model): Map<string, number> {
  const clients = model.nodeIds.filter((id) => {
    const node = model.nodes.get(id);
    return node !== undefined && isClient(node);
  });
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

/** What a node sends out per class, before the per-edge split (A§8.4 transfer functions). */
function outgoing(
  model: Model,
  id: string,
  inflow: Flow,
  opts: PropagateOptions,
  limiters: Propagation['limiters'],
): Record<TrafficClass, number> {
  const node = model.nodes.get(id);
  if (!node) return { read: 0, write: 0 };
  // A store ends every request, but each write it takes is one event on its change feeds (errata 2026-12-25).
  if (node.role === 'store' && node.archetype !== 'batch.window')
    return { read: 0, write: inflow.write };
  const lambda = inflow.read + inflow.write;
  const scaled = (out: number): Record<TrafficClass, number> =>
    lambda > 0
      ? { read: (inflow.read * out) / lambda, write: (inflow.write * out) / lambda }
      : { read: 0, write: out };
  switch (node.archetype) {
    case 'cache.distributed': {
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
    case 'cache.edge': {
      const served = cfg(node.config, 'cacheableFraction', 0) * cfg(node.config, 'edgeHitRatio', 0);
      return { read: inflow.read * (1 - served), write: inflow.write };
    }
    case 'filter': {
      const pass = 1 - cfg(node.config, 'blockShare', 0);
      return { read: inflow.read * pass, write: inflow.write * pass };
    }
    case 'limiter': {
      const limit = node.config['limitRps'];
      const admitted =
        opts.clampLimiters && typeof limit === 'number' ? Math.min(lambda, limit) : lambda;
      limiters.set(id, { offered: lambda, admitted });
      return scaled(admitted);
    }
    case 'buffer.queue':
    case 'buffer.stream': {
      if (typeof node.config['bufferSec'] === 'number') {
        // Delivery buffer (Firehose): one flush per buffer interval or per 5 MiB, whichever is sooner.
        if (!(lambda > 0)) return { read: 0, write: 0 };
        const perSec = Math.max(
          1 / cfg(node.config, 'bufferSec', 300),
          inflow.bytes / FIREHOSE_FLUSH_BYTES,
        );
        return { read: 0, write: perSec };
      }
      const mu = opts.drain?.get(id);
      if (mu === undefined || !Number.isFinite(mu)) return scaled(lambda);
      if (opts.forceDrain?.has(id)) return scaled(mu);
      return scaled(Math.min(lambda, mu));
    }
    case 'batch.window':
      return model.batch ? { read: 0, write: 0 } : { read: inflow.read, write: inflow.write };
    case 'source.batch':
      return { read: 0, write: 0 };
    default:
      return { read: inflow.read, write: inflow.write };
  }
}

/** Batch emitters send V ÷ W records/s, or files ÷ W on `batchUnit: file` edges, to every out-edge. */
function batchRoute(
  model: Model,
  edges: readonly REdge[],
): Map<string, Record<TrafficClass, number>> {
  const batch = model.batch;
  const result = new Map<string, Record<TrafficClass, number>>();
  for (const e of edges) {
    if (!batch || !e.carries.write || !(batch.windowSec > 0)) {
      result.set(e.id, { read: 0, write: 0 });
      continue;
    }
    const files = Math.ceil(batch.records / (batch.recordsPerFile ?? batch.records));
    const units = e.spec?.batchUnit === 'file' ? files : batch.records;
    result.set(e.id, { read: 0, write: (units / batch.windowSec) * e.share.write });
  }
  return result;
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
  opts: PropagateOptions = {},
): Propagation {
  const nodeIn = new Map<string, Flow>(model.nodeIds.map((id) => [id, zeroFlow()]));
  const seeds = new Map<string, Flow>();
  const edges = new Map<string, EdgeFlow>();
  const limiters: Propagation['limiters'] = new Map();
  const batchActive = opts.batch === true && model.batch !== undefined;
  const seed = (id: string, read: number, write: number) => {
    const flow = {
      read,
      write,
      bytes: (read + write) * payloadKB * KB,
      writeBytes: write * payloadKB * KB,
    };
    seeds.set(id, flow);
    nodeIn.set(id, { ...flow });
  };
  if (opts.requests !== false) {
    for (const [id, share] of clientShares(model)) {
      const read = entryRps * share * readShare;
      seed(id, read, entryRps * share - read);
    }
  }
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    if (node?.archetype === 'source.schedule' && opts.requests !== false) {
      seed(id, 0, cfg(node.config, 'invocationsPerMinute', 0) / 60);
    } else if (node?.archetype === 'source.batch' && batchActive && model.batch) {
      seed(id, 0, model.batch.windowSec > 0 ? model.batch.records / model.batch.windowSec : 0);
    }
  }

  for (const id of model.order) {
    const inflow = nodeIn.get(id) ?? zeroFlow();
    const outEdges = model.out.get(id) ?? [];
    const archetype = model.nodes.get(id)?.archetype;
    const routed =
      batchActive && (archetype === 'source.batch' || archetype === 'batch.window')
        ? batchRoute(model, outEdges)
        : routeOut(outEdges, outgoing(model, id, inflow, opts, limiters));
    const arrivals = inflow.read + inflow.write;
    for (const edge of outEdges) {
      const source = { ...(routed.get(edge.id) ?? { read: 0, write: 0 }) };
      // A reader of a stream keeps its own pace; `outgoing` has already held back a queue.
      const pace = archetype === 'buffer.stream' ? opts.drain?.get(edge.id) : undefined;
      if (pace !== undefined && Number.isFinite(pace) && arrivals > 0) {
        const taken = opts.forceDrain?.has(edge.id) ? pace : Math.min(arrivals, pace);
        for (const cls of CLASSES) source[cls] = (source[cls] * taken) / arrivals;
      }
      const factor = edge.calls * edge.attempts;
      const arriving = { read: 0, write: 0 };
      for (const cls of CLASSES) {
        const amount = source[cls] * factor;
        for (const [to, k] of Object.entries(edge.classMap[cls]) as [TrafficClass, number][]) {
          arriving[to] += amount * k;
        }
      }
      const bytes = (arriving.read + arriving.write) * edge.payloadKB * KB;
      const writeBytes = arriving.write * edge.payloadKB * KB;
      // Object storage counts files, not the records in them (A§8.9); the data stays the same.
      arriving.write /= edge.itemsPerFile;
      edges.set(edge.id, { source, read: arriving.read, write: arriving.write, bytes });
      const target = nodeIn.get(edge.target);
      if (target) {
        target.read += arriving.read;
        target.write += arriving.write;
        target.bytes += bytes;
        target.writeBytes += writeBytes;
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

  return {
    entryRps,
    unit: opts.unit === true,
    ...(batchActive && model.batch ? { batch: model.batch } : {}),
    seeds,
    nodeIn,
    edges,
    cacheOps,
    limiters,
  };
}
