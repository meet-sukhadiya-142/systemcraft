import type { Health } from '@systemcraft/domain';
import { surviving } from './failure.js';
import { isDeadLetter, isSource, type Model, type Propagation, type RNode } from './model.js';
import {
  addFrac,
  classify,
  erlangC,
  type Frac,
  frac,
  fracGreater,
  fracValue,
  fmt,
} from './numeric.js';

// Capacity, utilisation and health (module 03 ENG-06, A§8.7) and node latency (ENG-07, A§8.8).

export interface Dimension {
  dim: string;
  /** Reported capacity in the dimension's unit. */
  capacity: number;
  util: Frac;
  formulaId: string;
  expression: string;
  inputs: Record<string, number | string>;
}

export interface NodeLoad {
  read: number;
  write: number;
  bytes: number;
  opsPerSec?: number;
  dims: Dimension[];
  binding?: Dimension;
  /** Serving replicas when they differ from the configured count: autoscaling (A§8.7) or a failure test (A§9.4). */
  replicas?: number;
  /** Concurrent executions N of a function pool. */
  concurrency?: number;
}

const num = (node: RNode, key: string, fallback: number): number => {
  const value = node.config[key];
  return typeof value === 'number' ? value : fallback;
};

const capacityValue = (node: RNode, dimension: string): number | undefined =>
  node.capacity.find((c) => c.dimension === dimension && c.value !== undefined)?.value;

export interface PoolShape {
  replicas: number;
  cpuMs: number;
  perInstance: number;
  servers: number;
  baselineShare?: number;
}

export function poolShape(node: RNode): PoolShape {
  const replicas = num(node, 'replicas', 1);
  const cpuMs = num(node, 'cpuMsPerRequest', 4);
  const vcpu = node.tier?.vcpu;
  const perInstance =
    vcpu !== undefined ? (vcpu * 1000) / cpuMs : ((capacityValue(node, 'cpu') ?? 0) * 4) / cpuMs;
  const servers = vcpu !== undefined && vcpu >= 1 ? Math.floor(vcpu) : 1;
  return { replicas, cpuMs, perInstance, servers, baselineShare: node.tier?.baselineShare };
}

/** A§8.7 autoscaling: clamp(⌈λ ÷ (per-instance capacity × target)⌉, min, max); the maximum for ceilings. */
export function autoscaledReplicas(
  node: RNode,
  lambda: number,
  perInstance: number,
  unit: boolean,
): number | undefined {
  const a = node.spec.policies?.autoscaling;
  if (!a) return undefined;
  if (unit) return a.max;
  if (!(lambda > 0) || !(perInstance > 0)) return a.min;
  return Math.min(a.max, Math.max(a.min, Math.ceil(lambda / (perInstance * a.target))));
}

export interface FunctionShape {
  limit: number;
  account: number;
  durationMs: number;
  /** Records per invocation: the batch size when fed by a queue or stream, else 1. */
  batch: number;
  memoryMB: number;
  provisioned: number;
  coldStartRate: number;
}

/** `pool.concurrency` (A§8.7): limit = maximum or reserved concurrency, else the account pool; stream consumers run one batch per shard. */
export function functionShape(model: Model, node: RNode): FunctionShape {
  const account = capacityValue(node, 'concurrency') ?? 1000;
  const reserved = num(node, 'reservedConcurrency', 0);
  let limit = num(node, 'maxConcurrency', reserved > 0 ? reserved : account);
  let fromBuffer = false;
  let shards = 0;
  for (const e of model.in.get(node.id) ?? []) {
    const source = model.nodes.get(e.source);
    if (!source?.archetype.startsWith('buffer.')) continue;
    fromBuffer = true;
    if (source.archetype === 'buffer.stream' && typeof source.config['bufferSec'] !== 'number') {
      shards += num(source, 'shards', num(source, 'partitions', 1));
    }
  }
  if (shards > 0) limit = Math.min(limit, shards);
  return {
    limit,
    account,
    durationMs: num(node, 'durationMs', 100),
    batch: fromBuffer ? num(node, 'batchSize', 1) : 1,
    memoryMB: num(node, 'memoryMB', model.assumption('function.memoryMB', 512)),
    provisioned: num(node, 'provisionedConcurrency', 0),
    coldStartRate: num(node, 'coldStartRate', model.assumption('function.coldStartRate', 0.01)),
  };
}

/** A sink's enforced rate: the provider limit, a sending quota or a fixed service rate. */
export function sinkLimit(node: RNode): number | undefined {
  if (node.archetype === 'sink.quota') return num(node, 'sendRateLimit', 14);
  if (node.archetype !== 'sink.external') return undefined;
  const rate = node.config['rateLimitRps'];
  return typeof rate === 'number' ? rate : capacityValue(node, 'requests');
}

/** Messages/s one consumer can take from a buffer, capped by its synchronous sink limits (A§8.6). */
function consumerRate(model: Model, edge: { target: string }): number {
  const target = model.nodes.get(edge.target);
  if (!target) return 0;
  let rate = Number.POSITIVE_INFINITY;
  if (target.archetype === 'pool.instances') {
    const p = poolShape(target);
    rate = surviving(target, target.spec.policies?.autoscaling?.max ?? p.replicas) * p.perInstance;
  } else if (target.archetype === 'pool.concurrency') {
    const f = functionShape(model, target);
    rate = f.durationMs > 0 ? (f.limit * f.batch * 1000) / f.durationMs : rate;
  }
  for (const out of model.out.get(target.id) ?? []) {
    const sink = model.nodes.get(out.target);
    const limit = out.mode === 'sync' && sink ? sinkLimit(sink) : undefined;
    const factor = out.calls * out.attempts;
    if (limit !== undefined && factor > 0) rate = Math.min(rate, limit / factor);
  }
  return rate;
}

/**
 * Drain rate μ of a processing buffer (A§8.6): queues add competing consumers, streams take the slowest
 * consumer group, capped at the drain-cap share. Undefined for dead-letter and delivery buffers; 0 with no
 * consumer; Infinity when no consumer has a modelled limit.
 */
export function drainRate(model: Model, node: RNode): number | undefined {
  if (!node.archetype.startsWith('buffer.') || isDeadLetter(node)) return undefined;
  if (typeof node.config['bufferSec'] === 'number') return undefined;
  const rates = (model.out.get(node.id) ?? []).map((e) => consumerRate(model, e));
  if (rates.length === 0) return 0;
  const raw =
    node.archetype === 'buffer.stream'
      ? rates.reduce((a, b) => Math.min(a, b))
      : rates.reduce((a, b) => a + b, 0);
  return Number.isFinite(raw)
    ? raw * model.assumption('queue.consumerDrainCap', 0.95)
    : Number.POSITIVE_INFINITY;
}

export interface StoreShape {
  vcpu: number;
  muRead: number;
  muWrite: number;
  /** Readable standbys of a Multi-AZ DB cluster: the primary's instance class. */
  standbys: number;
  /** Read replicas: always one `sql.replica` each, whatever the primary's tier (A§5.15). */
  replicas: number;
  readers: number;
  replicaOps: number;
  replicaVcpu: number;
  replicaBaseMs: number;
  applyFactor: number;
  writeExtraMs: number;
  /** False when a failure test took the only primary (A§9.4). */
  primaryUp: boolean;
}

export function storeShape(node: RNode, model: Model): StoreShape {
  const vcpu = node.tier?.vcpu ?? 2;
  const chart = capacityValue(node, 'ops');
  const muRead = chart ?? vcpu * model.assumption('rdbms.readsPerVcpu', 500);
  const muWrite = chart ?? vcpu * model.assumption('rdbms.writesPerVcpu', 150);
  // A promoted reader stops reading (A§9.4).
  const promoted = node.fault?.primary === 'promoted' ? 1 : 0;
  const standbys = Math.max(0, (node.deployment?.readableInstancesPerNode ?? 1) - 1 - promoted);
  const replicas = surviving(node, num(node, 'readReplicas', 0));
  return {
    vcpu,
    muRead,
    muWrite,
    standbys,
    replicas,
    readers: replicas + standbys,
    replicaOps: capacityValue(node, 'replicaOps') ?? muRead,
    replicaVcpu: model.assumption('rdbms.replicaVcpu', 2),
    replicaBaseMs: model.assumption('rdbms.replicaBaseMs', 5),
    applyFactor: model.assumption('rdbms.replicaApplyFactor', 0.25),
    writeExtraMs: (node.deployment?.writeLatencyExtraMs ?? 0) + (node.latency.lfWriteExtraMs ?? 0),
    primaryUp: node.fault?.primary !== 'lost',
  };
}

/**
 * The reader groups of a relational store (A§8.7). Reads split evenly over the n readers; each reader
 * also replays writes at the apply factor. A standby has the primary's capacity, a replica `replicaOps`.
 */
export function readerGroups(
  s: StoreShape,
): { kind: 'standby' | 'replica'; count: number; muRead: number; muWrite: number }[] {
  const groups: ReturnType<typeof readerGroups> = [];
  if (s.standbys > 0)
    groups.push({ kind: 'standby', count: s.standbys, muRead: s.muRead, muWrite: s.muWrite });
  if (s.replicas > 0)
    groups.push({
      kind: 'replica',
      count: s.replicas,
      muRead: s.replicaOps,
      muWrite: s.replicaOps,
    });
  return groups;
}

const readerUtil = (
  s: StoreShape,
  g: ReturnType<typeof readerGroups>[number],
  read: number,
  write: number,
): Frac => addFrac(frac(read, s.readers * g.muRead), frac(s.applyFactor * write, g.muWrite));

export interface CacheShape {
  shards: number;
  opsPerShard: number;
  replicas: number;
  readFromReplica: boolean;
  hitRatio: number;
}

export function cacheShape(node: RNode): CacheShape {
  // Each surviving node of a shard holds all of its keys; with none left the cache serves nothing (A§9.4).
  const copies = surviving(node, 1 + num(node, 'replicasPerShard', 0));
  return {
    shards: copies > 0 ? num(node, 'shards', 1) : 0,
    opsPerShard: capacityValue(node, 'ops') ?? 0,
    replicas: Math.max(0, copies - 1),
    readFromReplica: node.config['readFromReplica'] === true,
    hitRatio: num(node, 'hitRatio', 0),
  };
}

export interface DynamoUnits {
  kb: number;
  rruPerRead: number;
  wruPerWrite: number;
  rru: number;
  wru: number;
  wruBase: number;
  hot: number;
  tableReads: number;
  tableWrites: number;
  partitionReads: number;
  partitionWrites: number;
}

/**
 * DynamoDB request units (A§8.7): WRU = ⌈KB⌉ × (1 + transactional share) per table write, plus one copy per
 * GSI; RRU = ⌈KB ÷ 4⌉ × (½ eventual, 1 strong) for plain reads and × 2 for transactional reads.
 */
export function dynamoUnits(
  node: RNode,
  inflow: { read: number; write: number; bytes: number },
  fallbackKB: number,
): DynamoUnits {
  const lambda = inflow.read + inflow.write;
  const configured = node.config['itemSizeKB'];
  const kb =
    typeof configured === 'number'
      ? configured
      : lambda > 0 && inflow.bytes > 0
        ? inflow.bytes / lambda / 1024
        : fallbackKB;
  const ts = num(node, 'transactionalShare', 0);
  const gsi = num(node, 'gsiCount', 0);
  const strong = node.config['readConsistency'] === 'strong';
  const readBlocks = Math.ceil(kb / 4);
  const rruPerRead = readBlocks * (strong ? 1 : 0.5) * (1 - ts) + readBlocks * 2 * ts;
  const wruBasePerWrite = Math.ceil(kb) * (1 + ts);
  const wruPerWrite = wruBasePerWrite * (1 + gsi);
  return {
    kb,
    rruPerRead,
    wruPerWrite,
    rru: inflow.read * rruPerRead,
    wru: inflow.write * wruPerWrite,
    wruBase: inflow.write * wruBasePerWrite,
    hot: num(node, 'hotKeyShare', 0),
    tableReads: capacityValue(node, 'tableReads') ?? 40000,
    tableWrites: capacityValue(node, 'tableWrites') ?? 40000,
    partitionReads: capacityValue(node, 'partitionReads') ?? 3000,
    partitionWrites: capacityValue(node, 'partitionWrites') ?? 1000,
  };
}

/** Per-regime quota dimensions of a queue or stream, plus steady drain on the unit pass (A§8.6). */
function bufferDims(
  model: Model,
  node: RNode,
  inflow: { read: number; write: number; bytes: number },
  prop: Propagation,
  dims: Dimension[],
): void {
  const m = inflow.read + inflow.write;
  const quota = (dim: string, rate: number, cap: number, expression: string) =>
    dims.push({
      dim,
      capacity: cap,
      util: frac(rate, cap),
      formulaId: 'cap.bufferQuota',
      expression: `${expression} = ${fmt(rate)} ÷ ${fmt(cap)}`,
      inputs: { rate, capacity: cap },
    });
  const fifo = capacityValue(node, 'throughput');
  if (fifo !== undefined) quota('throughput', m, fifo, 'messages/s ÷ FIFO throughput');
  const shardRecords = capacityValue(node, 'shardRecords');
  if (shardRecords !== undefined) {
    const shards = num(node, 'shards', 1);
    const consumers = Math.max(1, (model.out.get(node.id) ?? []).length);
    quota('shardRecords', m, shards * shardRecords, 'records/s ÷ (shards × 1,000)');
    quota(
      'shardWriteBytes',
      inflow.bytes,
      shards * (capacityValue(node, 'shardWriteBytes') ?? 1048576),
      'bytes/s ÷ (shards × 1 MiB)',
    );
    quota(
      'shardReadBytes',
      inflow.bytes * consumers,
      shards * (capacityValue(node, 'shardReadBytes') ?? 2097152),
      `bytes/s × ${consumers} consumer(s) ÷ (shards × 2 MiB)`,
    );
  }
  const broker = capacityValue(node, 'brokerRequests');
  if (broker !== undefined) {
    const brokers = surviving(node, num(node, 'brokers', 2));
    quota(
      'brokerRequests',
      m,
      brokers * broker,
      `messages/s ÷ (brokers × ${node.tier?.id ?? 'tier'} rate)`,
    );
  }
  const records = capacityValue(node, 'records');
  if (records !== undefined) quota('records', m, records, 'records/s ÷ delivery quota');
  if (prop.unit) {
    const mu = drainRate(model, node);
    if (mu !== undefined && Number.isFinite(mu)) {
      dims.push({
        dim: 'steadyDrain',
        capacity: mu,
        util: frac(m, mu),
        formulaId: 'queue.drain',
        expression: `arrivals ÷ drain μ = ${fmt(m)} ÷ ${fmt(mu)}`,
        inputs: { arrivalMps: m, drainRateMps: mu },
      });
    }
  }
}

/** Every capacity dimension of a node at one propagation (A§8.7 table), in a fixed order. */
export function nodeLoad(model: Model, node: RNode, prop: Propagation): NodeLoad {
  const inflow = prop.nodeIn.get(node.id) ?? { read: 0, write: 0, bytes: 0 };
  const lambda = inflow.read + inflow.write;
  const dims: Dimension[] = [];
  const load: NodeLoad = { read: inflow.read, write: inflow.write, bytes: inflow.bytes, dims };

  switch (node.archetype) {
    case 'pool.instances': {
      const p = poolShape(node);
      const scaled = autoscaledReplicas(node, lambda, p.perInstance, prop.unit);
      const replicas = surviving(node, scaled ?? p.replicas);
      if (scaled !== undefined || node.fault?.loss) load.replicas = replicas;
      const cap = replicas * p.perInstance;
      dims.push({
        dim: 'cpu',
        capacity: cap,
        util: frac(lambda, cap),
        formulaId: scaled === undefined ? 'cap.pool' : 'cap.autoscale',
        expression:
          scaled === undefined
            ? `λ ÷ (replicas × vCPU × 1,000 ÷ cpuMs) = ${fmt(lambda)} ÷ (${replicas} × ${fmt(p.perInstance)})`
            : `λ ÷ (effective replicas × per-instance RPS) = ${fmt(lambda)} ÷ (${replicas} × ${fmt(p.perInstance)}); replicas = clamp(⌈λ ÷ (per-instance × target)⌉, min, max)`,
        inputs: {
          lambda,
          replicas,
          perInstanceRps: p.perInstance,
          cpuMsPerRequest: p.cpuMs,
        },
      });
      if (p.baselineShare !== undefined) {
        const base = cap * p.baselineShare;
        dims.push({
          dim: 'cpuBaseline',
          capacity: base,
          util: frac(lambda, base),
          formulaId: 'cap.pool',
          expression: `λ ÷ (CPU capacity × baseline share) = ${fmt(lambda)} ÷ (${fmt(cap)} × ${fmt(p.baselineShare)})`,
          inputs: { lambda, cpuCapacity: cap, baselineShare: p.baselineShare },
        });
      }
      break;
    }
    case 'router.quota': {
      const account = capacityValue(node, 'requests') ?? 0;
      let shared = 0;
      for (const id of model.nodeIds) {
        const other = model.nodes.get(id);
        if (other?.variant.family !== node.variant.family || other.archetype !== node.archetype)
          continue;
        const f = prop.nodeIn.get(id);
        shared += (f?.read ?? 0) + (f?.write ?? 0);
      }
      dims.push({
        dim: 'requests',
        capacity: account,
        util: frac(shared, account),
        formulaId: 'util.law',
        expression: `Σ λ over every ${node.variant.family} node ÷ account quota = ${fmt(shared)} ÷ ${fmt(account)}`,
        inputs: { accountLambda: shared, accountQuotaRps: account },
      });
      const throttle = num(node, 'throttleRps', account);
      dims.push({
        dim: 'throttle',
        capacity: throttle,
        util: frac(lambda, throttle),
        formulaId: 'util.law',
        expression: `λ ÷ throttleRps = ${fmt(lambda)} ÷ ${fmt(throttle)}`,
        inputs: { lambda, throttleRps: throttle },
      });
      break;
    }
    case 'router.elastic': {
      const tierRps = capacityValue(node, 'requests');
      if (tierRps !== undefined) {
        dims.push({
          dim: 'requests',
          capacity: tierRps,
          util: frac(lambda, tierRps),
          formulaId: 'cap.lbTier',
          expression: `λ ÷ ${node.tier?.id ?? 'tier'} RPS = ${fmt(lambda)} ÷ ${fmt(tierRps)}`,
          inputs: { lambda, tierRps },
        });
      }
      break;
    }
    case 'cache.distributed': {
      const c = cacheShape(node);
      const ops = prop.cacheOps.get(node.id) ?? { lookups: 0, fills: 0, writeOps: 0 };
      const total = ops.lookups + ops.fills + ops.writeOps;
      load.opsPerSec = total;
      const k = c.readFromReplica ? 1 + c.replicas : 1;
      const cap = c.shards * c.opsPerShard;
      dims.push({
        dim: 'ops',
        capacity: cap,
        util: frac(ops.lookups + k * (ops.fills + ops.writeOps), cap * k),
        formulaId: 'cache.ops',
        expression: c.readFromReplica
          ? `lookups ÷ (shards × ops × ${k}) + (fills + writes) ÷ (shards × ops)`
          : `(lookups + fills + writes) ÷ (shards × ops/shard) = (${fmt(ops.lookups)} + ${fmt(ops.fills)} + ${fmt(ops.writeOps)}) ÷ (${c.shards} × ${fmt(c.opsPerShard)})`,
        inputs: {
          lookups: ops.lookups,
          fills: ops.fills,
          writeOps: ops.writeOps,
          shards: c.shards,
          opsPerShard: c.opsPerShard,
        },
      });
      break;
    }
    case 'store.primaryReplica': {
      const s = storeShape(node, model);
      const readsOnPrimary = s.readers > 0 ? 0 : inflow.read;
      const primary = !s.primaryUp
        ? frac(inflow.write + readsOnPrimary, 0)
        : s.muRead === s.muWrite
          ? frac(inflow.write + readsOnPrimary, s.muWrite)
          : addFrac(frac(inflow.write, s.muWrite), frac(readsOnPrimary, s.muRead));
      dims.push({
        dim: 'cpu',
        capacity: s.primaryUp ? s.muWrite : 0,
        util: primary,
        formulaId: 'util.primaryReplica',
        expression: !s.primaryUp
          ? `the primary is lost: ${fmt(inflow.write + readsOnPrimary)} ops/s ÷ 0`
          : `λw ÷ μw + λr,primary ÷ μr = ${fmt(inflow.write)} ÷ ${fmt(s.muWrite)} + ${fmt(readsOnPrimary)} ÷ ${fmt(s.muRead)}`,
        inputs: {
          writeRps: inflow.write,
          primaryReadRps: readsOnPrimary,
          muWrite: s.muWrite,
          muRead: s.muRead,
        },
      });
      if (s.readers > 0) {
        // The busiest reader group binds; readers of one group are identical.
        let worst: { g: ReturnType<typeof readerGroups>[number]; util: Frac } | undefined;
        for (const g of readerGroups(s)) {
          const util = readerUtil(s, g, inflow.read, inflow.write);
          if (!worst || fracGreater(util, worst.util)) worst = { g, util };
        }
        if (worst) {
          const { g, util } = worst;
          dims.push({
            dim: 'replica',
            capacity: s.readers * g.muRead,
            util,
            formulaId: 'util.primaryReplica',
            expression: `(λr ÷ n) ÷ μr + ${fmt(s.applyFactor)} × λw ÷ μw = (${fmt(inflow.read)} ÷ ${s.readers}) ÷ ${fmt(g.muRead)} + ${fmt(s.applyFactor)} × ${fmt(inflow.write)} ÷ ${fmt(g.muWrite)} (${g.kind})`,
            inputs: {
              readRps: inflow.read,
              readers: s.readers,
              writeRps: inflow.write,
              readerKind: g.kind,
              readerOps: g.muRead,
              applyFactor: s.applyFactor,
            },
          });
        }
      }
      break;
    }
    case 'router.fanout':
    case 'sink.external':
    case 'sink.quota': {
      const limit =
        node.archetype === 'router.fanout' ? capacityValue(node, 'requests') : sinkLimit(node);
      if (limit === undefined) break;
      const dim =
        node.archetype === 'sink.quota'
          ? 'sendRate'
          : node.archetype === 'router.fanout'
            ? 'requests'
            : 'rateLimit';
      let offered = lambda;
      if (node.archetype === 'router.fanout') {
        offered = 0;
        for (const id of model.nodeIds) {
          if (model.nodes.get(id)?.variant.id !== node.variant.id) continue;
          const f = prop.nodeIn.get(id);
          offered += (f?.read ?? 0) + (f?.write ?? 0);
        }
      }
      dims.push({
        dim,
        capacity: limit,
        util: frac(offered, limit),
        formulaId: 'util.law',
        expression: `${node.archetype === 'router.fanout' ? `Σ λ over every ${node.variant.id} node` : 'λ'} ÷ limit = ${fmt(offered)} ÷ ${fmt(limit)}`,
        inputs: { lambda: offered, limitRps: limit },
      });
      break;
    }
    case 'limiter': {
      const limit = node.config['limitRps'];
      if (typeof limit !== 'number') break;
      dims.push({
        dim: 'admission',
        capacity: limit,
        util: frac(lambda, limit),
        formulaId: 'cap.limiter',
        expression: `offered ÷ limitRps = ${fmt(lambda)} ÷ ${fmt(limit)}; admitted = min(offered, limit)`,
        inputs: { offeredRps: lambda, limitRps: limit },
      });
      break;
    }
    case 'pool.concurrency': {
      const f = functionShape(model, node);
      const invocations = lambda / f.batch;
      const n = (invocations * f.durationMs) / 1000;
      load.concurrency = n;
      dims.push({
        dim: 'concurrency',
        capacity: f.limit,
        util: frac(n, f.limit),
        formulaId: 'cap.concurrency',
        expression: `N = (λ ÷ batch) × duration ÷ 1,000 = (${fmt(lambda)} ÷ ${f.batch}) × ${fmt(f.durationMs)} ÷ 1,000 = ${fmt(n)}; N ÷ limit ${fmt(f.limit)}`,
        inputs: { lambda, batchSize: f.batch, durationMs: f.durationMs, concurrencyLimit: f.limit },
      });
      const functions = model.nodeIds.filter(
        (id) => model.nodes.get(id)?.archetype === 'pool.concurrency',
      );
      if (functions.length > 1) {
        let shared = 0;
        for (const id of functions) {
          const other = model.nodes.get(id);
          if (!other) continue;
          const g = functionShape(model, other);
          const fl = prop.nodeIn.get(id);
          shared += (((fl?.read ?? 0) + (fl?.write ?? 0)) / g.batch) * (g.durationMs / 1000);
        }
        dims.push({
          dim: 'accountConcurrency',
          capacity: f.account,
          util: frac(shared, f.account),
          formulaId: 'cap.concurrency',
          expression: `Σ N over every function ÷ account concurrency = ${fmt(shared)} ÷ ${fmt(f.account)}`,
          inputs: { accountConcurrency: shared, accountLimit: f.account },
        });
      }
      break;
    }
    case 'store.requestUnits': {
      const d = dynamoUnits(node, inflow, 1);
      dims.push(
        {
          dim: 'tableReads',
          capacity: d.tableReads,
          util: frac(d.rru, d.tableReads),
          formulaId: 'cap.requestUnits',
          expression: `reads × RRU per read ÷ table limit = ${fmt(inflow.read)} × ${fmt(d.rruPerRead)} ÷ ${fmt(d.tableReads)}`,
          inputs: { readRps: inflow.read, rruPerRead: d.rruPerRead, tableReadLimit: d.tableReads },
        },
        {
          dim: 'tableWrites',
          capacity: d.tableWrites,
          util: frac(d.wru, d.tableWrites),
          formulaId: 'cap.requestUnits',
          expression: `writes × WRU per write ÷ table limit = ${fmt(inflow.write)} × ${fmt(d.wruPerWrite)} ÷ ${fmt(d.tableWrites)}`,
          inputs: {
            writeRps: inflow.write,
            wruPerWrite: d.wruPerWrite,
            tableWriteLimit: d.tableWrites,
          },
        },
      );
      if (d.hot > 0) {
        dims.push(
          {
            dim: 'hotPartitionReads',
            capacity: d.partitionReads,
            util: frac(d.hot * d.rru, d.partitionReads),
            formulaId: 'cap.hotPartition',
            expression: `hot-key share × RRU/s ÷ partition limit = ${fmt(d.hot)} × ${fmt(d.rru)} ÷ ${fmt(d.partitionReads)}`,
            inputs: { hotKeyShare: d.hot, rruPerSec: d.rru, partitionReadLimit: d.partitionReads },
          },
          {
            dim: 'hotPartitionWrites',
            capacity: d.partitionWrites,
            util: frac(d.hot * d.wruBase, d.partitionWrites),
            formulaId: 'cap.hotPartition',
            expression: `hot-key share × base-table WRU/s ÷ partition limit = ${fmt(d.hot)} × ${fmt(d.wruBase)} ÷ ${fmt(d.partitionWrites)}`,
            inputs: {
              hotKeyShare: d.hot,
              wruPerSec: d.wruBase,
              partitionWriteLimit: d.partitionWrites,
            },
          },
        );
      }
      break;
    }
    case 'store.requestQuota': {
      const prefixes = num(node, 'prefixes', 1);
      for (const [dim, rate] of [
        ['writes', inflow.write],
        ['reads', inflow.read],
      ] as const) {
        const perPrefix = capacityValue(node, dim);
        if (perPrefix === undefined) continue;
        dims.push({
          dim,
          capacity: prefixes * perPrefix,
          util: frac(rate, prefixes * perPrefix),
          formulaId: 'util.law',
          expression: `${dim} ÷ (prefixes × ${fmt(perPrefix)}/s) = ${fmt(rate)} ÷ (${prefixes} × ${fmt(perPrefix)})`,
          inputs: { rate, prefixes, perPrefixRps: perPrefix },
        });
      }
      break;
    }
    case 'buffer.queue':
    case 'buffer.stream':
      bufferDims(model, node, inflow, prop, dims);
      break;
    case 'batch.window': {
      const perUnit = capacityValue(node, 'records');
      const units = num(node, 'dpus', num(node, 'rpus', 1));
      const batch = model.batch;
      const rate = batch
        ? prop.batch && batch.windowSec > 0
          ? batch.records / batch.windowSec
          : 0
        : lambda;
      if (perUnit === undefined || !(rate > 0)) break;
      dims.push({
        dim: 'records',
        capacity: units * perUnit,
        util: frac(rate, units * perUnit),
        formulaId: 'cap.batchWindow',
        expression: batch
          ? `(V ÷ W) ÷ (units × records/s per unit) = (${fmt(batch.records)} ÷ ${fmt(batch.windowSec)}) ÷ (${units} × ${fmt(perUnit)})`
          : `λ ÷ (units × records/s per unit) = ${fmt(rate)} ÷ (${units} × ${fmt(perUnit)})`,
        inputs: { recordsPerSec: rate, units, perUnitRecords: perUnit },
      });
      break;
    }
    default:
      break;
  }

  for (const d of dims) {
    if (!load.binding || fracGreater(d.util, load.binding.util)) load.binding = d;
  }
  return load;
}

/** Adds dimensions computed outside `nodeLoad` (queue simulation) and re-picks the binding one. */
export function addDims(load: NodeLoad, extra: readonly Dimension[]): void {
  for (const d of extra) {
    load.dims.push(d);
    if (!load.binding || fracGreater(d.util, load.binding.util)) load.binding = d;
  }
}

export function healthOf(node: RNode, load: NodeLoad): Health {
  const work = load.read + load.write + (load.opsPerSec ?? 0);
  if (work <= 0) return 'idle';
  if (!load.binding || isSource(node)) return 'elastic';
  return classify(load.binding.util);
}

export interface NodeLatency {
  read: number;
  write: number;
  servers?: number;
  serviceMs?: number;
  waitMs?: number;
  rhoService?: number;
  expression: string;
  inputs: Record<string, number | string>;
}

const IDLE: NodeLoad = { read: 0, write: 0, bytes: 0, dims: [] };

/** What a failure test leaves unable to answer: a tier with no serving unit, or a lost primary's traffic (A§9.4). */
function stoppedBy(model: Model, node: RNode, load: NodeLoad): { read: boolean; write: boolean } {
  if (!node.fault || load.read + load.write <= 0) return { read: false, write: false };
  if (node.archetype === 'store.primaryReplica') {
    const s = storeShape(node, model);
    return {
      read: !s.primaryUp && s.readers === 0 && load.read > 0,
      write: !s.primaryUp && load.write > 0,
    };
  }
  const down = node.fault.loss !== undefined && load.dims.some((d) => d.capacity === 0);
  return { read: down, write: down };
}

/** `latency.node` with a failure test's effect: a stopped tier never answers, a slowed one adds a fixed delay. */
export function nodeLatency(model: Model, node: RNode, load: NodeLoad): NodeLatency {
  const stopped = stoppedBy(model, node, load);
  if (stopped.read && stopped.write)
    return {
      read: Number.POSITIVE_INFINITY,
      write: Number.POSITIVE_INFINITY,
      expression: 'No instance is left to serve: unstable',
      inputs: { offeredRps: load.read + load.write },
    };
  const normal = servedLatency(model, node, load);
  if (stopped.read || stopped.write)
    return {
      ...normal,
      read: stopped.read ? Number.POSITIVE_INFINITY : normal.read,
      write: stopped.write ? Number.POSITIVE_INFINITY : normal.write,
      expression: `${normal.expression}; the primary is lost, so its traffic is unstable`,
    };
  const factor = node.fault?.slowdown;
  if (factor === undefined) return normal;
  const unloaded = servedLatency(model, node, IDLE);
  return {
    ...normal,
    read: normal.read + (factor - 1) * unloaded.read,
    write: normal.write + (factor - 1) * unloaded.write,
    expression: `${normal.expression}; plus ${factor - 1} × unloaded latency (${fmt(unloaded.read)} read, ${fmt(unloaded.write)} write)`,
    inputs: { ...normal.inputs, slowdownFactor: factor },
  };
}

/** `latency.node`: L = L_f + S + W_q (M/M/c) or L = L_f (delay). Infinity stands for unstable. */
function servedLatency(model: Model, node: RNode, load: NodeLoad): NodeLatency {
  const lf = node.latency.lfMs;
  if (node.archetype === 'pool.instances') {
    const p = poolShape(node);
    const io = num(node, 'ioOverheadMs', 0);
    const replicas = Math.max(1, load.replicas ?? p.replicas);
    const lambda = (load.read + load.write) / replicas;
    const serviceMs = (1000 * p.servers) / p.perInstance;
    const q = erlangC(p.servers, lambda, serviceMs);
    const baseline = load.dims.find((d) => d.dim === 'cpuBaseline');
    const baselineValue = baseline ? fracValue(baseline.util) : 0;
    const exhausted = baselineValue === 'unbounded' || baselineValue >= 1;
    const total = exhausted ? Number.POSITIVE_INFINITY : lf + io + serviceMs + q.waitMs;
    return {
      read: total,
      write: total,
      servers: p.servers,
      serviceMs,
      waitMs: q.waitMs,
      rhoService: q.rho,
      expression: `L_f + io + S + W_q = ${fmt(lf)} + ${fmt(io)} + ${fmt(serviceMs)} + ${fmt(q.waitMs)}${exhausted ? ' (CPU credits exhausted: unstable)' : ''}`,
      inputs: {
        lfMs: lf,
        ioOverheadMs: io,
        serviceMs,
        waitMs: q.waitMs,
        servers: p.servers,
        lambdaPerReplica: lambda,
        erlangC: q.c,
      },
    };
  }
  if (node.archetype === 'pool.concurrency') {
    const f = functionShape(model, node);
    const n = load.concurrency ?? 0;
    const coldMs =
      f.provisioned >= n ? 0 : f.coldStartRate * model.assumption('function.coldStartMs', 250);
    const invocations = (load.read + load.write) / f.batch;
    const q = erlangC(f.limit, invocations, f.durationMs);
    const total = lf + f.durationMs + coldMs + q.waitMs;
    return {
      read: total,
      write: total,
      servers: f.limit,
      serviceMs: f.durationMs,
      waitMs: q.waitMs,
      rhoService: q.rho,
      expression: `L_f + duration + cold-start share × cold start + W_q = ${fmt(lf)} + ${fmt(f.durationMs)} + ${fmt(coldMs)} + ${fmt(q.waitMs)}`,
      inputs: {
        lfMs: lf,
        durationMs: f.durationMs,
        coldStartMs: coldMs,
        waitMs: q.waitMs,
        concurrencyLimit: f.limit,
      },
    };
  }
  if (node.archetype === 'sink.external') {
    const base = num(node, 'baseLatencyMs', lf);
    return {
      read: base,
      write: base,
      expression: `L = provider base latency = ${fmt(base)} (delay model)`,
      inputs: { baseLatencyMs: base },
    };
  }
  if (node.archetype === 'cache.distributed' && node.latency.model !== 'delay') {
    const c = cacheShape(node);
    const ops = load.dims.find((d) => d.dim === 'ops');
    const rho = ops ? fracValue(ops.util) : 0;
    const serviceMs = c.opsPerShard > 0 ? 1000 / c.opsPerShard : 0;
    const lambda = rho === 'unbounded' ? Number.POSITIVE_INFINITY : rho * c.opsPerShard;
    const q = erlangC(1, lambda, serviceMs);
    const total = lf + serviceMs + q.waitMs;
    return {
      read: total,
      write: total,
      servers: 1,
      serviceMs,
      waitMs: q.waitMs,
      rhoService: q.rho,
      expression: `L_f + S + W_q = ${fmt(lf)} + ${fmt(serviceMs)} + ${fmt(q.waitMs)} (one server per shard)`,
      inputs: { lfMs: lf, serviceMs, waitMs: q.waitMs, lambdaPerShard: lambda },
    };
  }
  if (node.archetype === 'store.primaryReplica') {
    const s = storeShape(node, model);
    const c = Math.max(1, Math.floor(s.vcpu));
    const readsOnPrimary = s.readers > 0 ? 0 : load.read;
    const lambdaP = load.write + readsOnPrimary;
    const sRead = (1000 * c) / s.muRead;
    const sWrite = (1000 * c) / s.muWrite;
    const sBar = lambdaP > 0 ? (load.write * sWrite + readsOnPrimary * sRead) / lambdaP : sRead;
    const q = erlangC(c, lambdaP, sBar);
    const write = lf + s.writeExtraMs + sWrite + q.waitMs;
    let read = lf + sRead + q.waitMs;
    let replicaWait = 0;
    if (s.readers > 0) {
      // Each reader group queues on its own servers with its own unloaded latency; the slowest binds.
      // A standby is the primary's class (same L_f and c); a replica is an `sql.replica` (A§5.15).
      let worstRead = Number.NEGATIVE_INFINITY;
      for (const g of readerGroups(s)) {
        const rho = fracValue(readerUtil(s, g, load.read, load.write));
        const cg = g.kind === 'standby' ? c : Math.max(1, Math.floor(s.replicaVcpu));
        const sg = (1000 * cg) / g.muRead;
        const lfg = g.kind === 'standby' ? lf : Math.max(0, s.replicaBaseMs - sg);
        const lambda = rho === 'unbounded' ? Number.POSITIVE_INFINITY : rho * g.muRead;
        const rq = erlangC(cg, lambda, sg);
        const candidate = lfg + sg + rq.waitMs;
        if (candidate > worstRead) {
          worstRead = candidate;
          replicaWait = rq.waitMs;
        }
      }
      read = worstRead;
    }
    return {
      read,
      write,
      servers: c,
      serviceMs: sBar,
      waitMs: q.waitMs,
      rhoService: q.rho,
      expression: `read L_f + S_r + W_q = ${fmt(read)}; write L_f + extra + S_w + W_q = ${fmt(lf)} + ${fmt(s.writeExtraMs)} + ${fmt(sWrite)} + ${fmt(q.waitMs)}`,
      inputs: {
        lfMs: lf,
        serviceReadMs: sRead,
        serviceWriteMs: sWrite,
        waitMs: q.waitMs,
        writeExtraMs: s.writeExtraMs,
        replicaWaitMs: replicaWait,
        servers: c,
      },
    };
  }
  return {
    read: lf,
    write: lf,
    expression: `L = L_f = ${fmt(lf)} (delay model)`,
    inputs: { lfMs: lf },
  };
}
