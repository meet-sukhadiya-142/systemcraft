import type { Health } from '@systemcraft/domain';
import type { RegimeFlows } from '../propagate/propagate.js';
import { capacityValue, num, type ResolvedGraph, type ResolvedNode } from '../resolve/resolve.js';
import { classify, compareRatios, ratioValue, type Ratio } from './health.js';

// E1-D1-06, A§8.7 capacity models: pool.instances, store.primaryReplica, cache.distributed, router.quota (one account
// quota shared by every node of the service), router.elastic (a chart tier is a provisioned limit, cap.lbTier) and
// store.requestQuota. Two Day 2 models are simple enough to carry already: pool.concurrency (Little's law) and
// sink.external (calls ÷ the provider rate limit). Every other archetype reports Elastic: no ceiling is modelled.

export type Dimension = { name: string; ratio: Ratio; capacity: number };

export type NodeCapacity = {
  /** Empty when no ceiling is modelled (Elastic) or the node is a source. */
  dimensions: Dimension[];
  binding: Dimension | undefined;
  health: Health;
  /** Server pool for M/M/c latency: servers per replica, per-replica arrival rate, service time per class. */
  pool?: {
    servers: number;
    replicas: number;
    serviceMs: { read: number; write: number };
    /** Operations per second per server group (replica, primary instance or shard), by class. */
    perGroup: { read: number; write: number };
    /** ρ ≥ 1 on a burstable baseline makes the latency unstable without changing the service time (A§8.8). */
    baselineSaturated: boolean;
  };
  /** Operations per second on a cache (lookups + fills + write operations, A§8.5). */
  opsPerSec?: number;
  /** Reported capacities when they differ from the dimensions (a primary reports μr and μw for one cpu ratio). */
  reportedCapacity?: Record<string, number>;
  effectiveReplicas?: number;
};

const ELASTIC: NodeCapacity = { dimensions: [], binding: undefined, health: 'elastic' };

function withBinding(dimensions: Dimension[], extra: Partial<NodeCapacity> = {}): NodeCapacity {
  let binding: Dimension | undefined;
  for (const dimension of dimensions) {
    if (binding === undefined || compareRatios(dimension.ratio, binding.ratio) > 0) {
      binding = dimension;
    }
  }
  const health = binding === undefined ? 'elastic' : classify(binding.ratio);
  return { dimensions, binding, health, ...extra };
}

function poolInstances(node: ResolvedNode, demand: number): NodeCapacity {
  const cpuMs = num(node.config['cpuMsPerRequest'], 4);
  const vcpu = node.tier?.vcpu;
  // cap.pool: each vCPU completes 1,000 ÷ cpuMs requests per second; chart tiers give the chart rate (A§5.15).
  const perInstance =
    vcpu === undefined ? (capacityValue(node, 'cpu') ?? 0) : (vcpu * 1000) / cpuMs;
  const autoscaling = node.spec.policies?.autoscaling;
  let replicas = num(node.config['replicas'], 1);
  if (autoscaling !== undefined && perInstance > 0) {
    // Effective replicas = clamp(⌈λ ÷ (per-instance capacity × target)⌉, min, max) (A§8.7).
    const wanted = Math.ceil(demand / (perInstance * autoscaling.target));
    replicas = Math.min(autoscaling.max, Math.max(autoscaling.min, wanted));
  }
  const cpu = replicas * perInstance;
  const dimensions: Dimension[] = [
    { name: 'cpu', ratio: { demand, capacity: cpu }, capacity: cpu },
  ];
  const baselineShare = node.tier?.baselineShare;
  let baselineSaturated = false;
  if (baselineShare !== undefined) {
    const baseline = cpu * baselineShare;
    dimensions.push({
      name: 'cpuBaseline',
      ratio: { demand, capacity: baseline },
      capacity: baseline,
    });
    baselineSaturated = baseline <= 0 ? demand > 0 : demand >= baseline;
  }
  // A fractional-vCPU task is one slower server with the same total capacity (A§8.8).
  const servers = Math.max(1, Math.ceil(vcpu ?? 1));
  const serviceMs = perInstance > 0 ? (1000 * servers) / perInstance : cpuMs;
  return withBinding(dimensions, {
    effectiveReplicas: replicas,
    pool: {
      servers,
      replicas,
      serviceMs: { read: serviceMs, write: serviceMs },
      perGroup: { read: 0, write: 0 },
      baselineSaturated,
    },
  });
}

function primaryReplica(node: ResolvedNode, reads: number, writes: number): NodeCapacity {
  const vcpu = node.tier?.vcpu ?? 1;
  const readCap = capacityValue(node, 'readsPerSec') ?? vcpu * 500;
  const writeCap = capacityValue(node, 'writesPerSec') ?? vcpu * 150;
  // cap.primary: ρ = λw/μw + λr/μr on the primary, kept exact as one ratio over μw·μr (replica reads: E1-D2-03).
  const ratio = { demand: writes * readCap + reads * writeCap, capacity: writeCap * readCap };
  const servers = Math.max(1, Math.ceil(vcpu));
  return withBinding([{ name: 'cpu', ratio, capacity: Math.min(readCap, writeCap) }], {
    reportedCapacity: { readsPerSec: readCap, writesPerSec: writeCap },
    pool: {
      servers,
      replicas: 1,
      serviceMs: { read: (1000 * servers) / readCap, write: (1000 * servers) / writeCap },
      perGroup: { read: reads, write: writes },
      baselineSaturated: false,
    },
  });
}

function cacheDistributed(node: ResolvedNode, ops: number): NodeCapacity {
  const shards = num(node.config['shards'], 1);
  const perShard = capacityValue(node, 'ops') ?? 0;
  const capacity = shards * perShard;
  return withBinding([{ name: 'ops', ratio: { demand: ops, capacity }, capacity }], {
    opsPerSec: ops,
    pool: {
      servers: 1,
      replicas: shards,
      serviceMs: {
        read: perShard > 0 ? 1000 / perShard : 0,
        write: perShard > 0 ? 1000 / perShard : 0,
      },
      perGroup: { read: shards > 0 ? ops / shards : ops, write: 0 },
      baselineSaturated: false,
    },
  });
}

function poolConcurrency(node: ResolvedNode, demand: number): NodeCapacity {
  const durationMs = num(node.config['durationMs'], 28);
  const reserved = node.config['reservedConcurrency'];
  const limit = typeof reserved === 'number' ? reserved : (capacityValue(node, 'concurrency') ?? 0);
  // cap.lambda: N = invocations/s × duration (Little's law); the synchronous rate is at most 10 × concurrency.
  const concurrency = (demand * durationMs) / 1000;
  return withBinding(
    [
      { name: 'concurrency', ratio: { demand: concurrency, capacity: limit }, capacity: limit },
      { name: 'syncRate', ratio: { demand, capacity: 10 * limit }, capacity: 10 * limit },
    ],
    {
      pool: {
        servers: Math.max(1, limit),
        replicas: 1,
        serviceMs: { read: durationMs, write: durationMs },
        perGroup: { read: 0, write: 0 },
        baselineSaturated: false,
      },
    },
  );
}

/** Per-node capacity for one regime. Caches need their backed stores' inbound writes for invalidations (A§8.5). */
export function capacityOf(graph: ResolvedGraph, flows: RegimeFlows): Map<string, NodeCapacity> {
  const result = new Map<string, NodeCapacity>();
  const offered = (id: string) => flows.offered.get(id) ?? { read: 0, write: 0, bytesPerSec: 0 };
  const quotaUse = new Map<string, number>();
  for (const node of graph.nodes.values()) {
    if (node.variant.archetype === 'router.quota') {
      const flow = offered(node.id);
      quotaUse.set(
        node.variant.family,
        (quotaUse.get(node.variant.family) ?? 0) + flow.read + flow.write,
      );
    }
  }
  for (const node of graph.nodes.values()) {
    const flow = offered(node.id);
    const demand = flow.read + flow.write;
    const { archetype } = node.variant;
    let capacity: NodeCapacity;
    if (archetype === 'source' || archetype === 'source.schedule' || archetype === 'source.batch') {
      capacity = { dimensions: [], binding: undefined, health: demand > 0 ? 'elastic' : 'idle' };
    } else if (archetype === 'pool.instances') {
      capacity = poolInstances(node, demand);
    } else if (archetype === 'store.primaryReplica') {
      capacity = primaryReplica(node, flow.read, flow.write);
    } else if (archetype === 'cache.distributed') {
      const misses = flows.misses.get(node.id) ?? 0;
      const policy = node.config['writePolicy'];
      const writeOps =
        policy === 'write-through' || policy === 'write-behind'
          ? flow.write
          : (graph.backing.get(node.id) ?? []).reduce(
              (sum, store) => sum + offered(store).write,
              0,
            );
      capacity = cacheDistributed(node, flow.read + misses + writeOps);
    } else if (archetype === 'router.quota') {
      const quota = capacityValue(node, 'quotaRps') ?? 0;
      const dimensions: Dimension[] = [
        {
          name: 'quotaRps',
          ratio: { demand: quotaUse.get(node.variant.family) ?? 0, capacity: quota },
          capacity: quota,
        },
      ];
      const throttle = node.config['throttleRps'];
      if (typeof throttle === 'number') {
        dimensions.push({
          name: 'throttleRps',
          ratio: { demand, capacity: throttle },
          capacity: throttle,
        });
      }
      capacity = withBinding(dimensions);
    } else if (archetype === 'router.elastic') {
      const limit = capacityValue(node, 'rps');
      capacity =
        node.tier === undefined || limit === undefined
          ? ELASTIC
          : withBinding([{ name: 'rps', ratio: { demand, capacity: limit }, capacity: limit }]);
    } else if (archetype === 'store.requestQuota') {
      const prefixes = num(node.config['prefixes'], 1);
      const writeCap = prefixes * (capacityValue(node, 'writesPerSec') ?? 0);
      const readCap = prefixes * (capacityValue(node, 'readsPerSec') ?? 0);
      capacity = withBinding([
        { name: 'readsPerSec', ratio: { demand: flow.read, capacity: readCap }, capacity: readCap },
        {
          name: 'writesPerSec',
          ratio: { demand: flow.write, capacity: writeCap },
          capacity: writeCap,
        },
      ]);
    } else if (archetype === 'pool.concurrency') {
      capacity = poolConcurrency(node, demand);
    } else if (archetype === 'sink.external' || archetype === 'sink.quota') {
      const limit = num(node.config['rateLimitRps'] ?? node.config['sendRatePerSec'], 0);
      capacity = withBinding([
        { name: 'rateLimitRps', ratio: { demand, capacity: limit }, capacity: limit },
      ]);
    } else {
      capacity = { ...ELASTIC, health: demand > 0 ? 'elastic' : 'idle' };
    }
    if (capacity.binding !== undefined && demand <= 0 && capacity.binding.ratio.demand <= 0) {
      capacity = { ...capacity, health: 'idle' };
    }
    result.set(node.id, capacity);
  }
  return result;
}

export function rhoOf(capacity: NodeCapacity): number | 'unbounded' | 'not_applicable' {
  return capacity.binding === undefined ? 'not_applicable' : ratioValue(capacity.binding.ratio);
}
