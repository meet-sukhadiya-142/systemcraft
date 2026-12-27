import { type Health, isAurora } from '@systemcraft/domain';
import { surviving } from './failure.js';
import {
  type Flow,
  isDeadLetter,
  isSource,
  type Model,
  type Propagation,
  type RNode,
  zeroFlow,
} from './model.js';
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
  /**
   * Set when the dimension does not grow with traffic (open connections, schedule counts, cluster size). The
   * ceiling search (`ceiling.beta`) assumes ρ grows with the entry rate, so it skips these (D-47).
   */
  loadIndependent?: boolean;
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

const str = (node: RNode, key: string, fallback: string): string => {
  const value = node.config[key];
  return typeof value === 'string' ? value : fallback;
};

/** The account quota pool a node's request quota belongs to (D-47: API Gateway HTTP, REST and WebSocket). */
const quotaPoolOf = (node: RNode): string | undefined =>
  node.capacity.find((c) => c.dimension === 'requests')?.quotaPool;

const flowOf = (prop: Propagation, id: string): number => {
  const f = prop.nodeIn.get(id);
  return (f?.read ?? 0) + (f?.write ?? 0);
};

const GIB = 1073741824;

/**
 * Default max_connections of a relational store (A§8.7, D-47): PostgreSQL LEAST(memory ÷ 9,531,392, 5,000),
 * MySQL memory ÷ 12,582,880 at most 16,000, where memory = tier GiB × rdbms.usableMemoryShare. Undefined for
 * stores without the formula (Aurora MySQL).
 */
export function maxConnections(model: Model, node: RNode): number | undefined {
  if (!node.capacity.some((c) => c.formulaId === 'rdbms.maxConnections')) return undefined;
  const memoryGB = node.tier?.memoryGB;
  if (memoryGB === undefined) return undefined;
  const bytes = memoryGB * GIB * model.assumption('rdbms.usableMemoryShare', 0.922);
  const mysql = node.variant.id === 'rdbms.mysql';
  return mysql
    ? Math.min(Math.floor(bytes / 12582880), 16000)
    : Math.min(Math.floor(bytes / 9531392), 5000);
}

/**
 * Connections a relational store holds open (A§8.7, D-47): each client replica keeps poolSizePerClient, each
 * concurrent function invocation one,
 */
export function storeConnections(model: Model, node: RNode, prop: Propagation): number {
  const pool = num(node, 'poolSizePerClient', 10);
  let total = 0;
  for (const e of model.in.get(node.id) ?? []) {
    if (e.mode !== 'sync') continue;
    const source = model.nodes.get(e.source);
    if (!source) continue;
    if (source.archetype === 'pool.instances') {
      const p = poolShape(source);
      const scaled = autoscaledReplicas(source, flowOf(prop, source.id), p.perInstance, prop.unit);
      total += surviving(source, scaled ?? p.replicas) * pool;
    } else if (source.archetype === 'pool.concurrency') {
      const f = functionShape(model, source);
      total += Math.min(f.limit, ((flowOf(prop, source.id) / f.batch) * f.durationMs) / 1000);
    }
    // Cache-aside misses and other hops travel over their caller's connections, so they add none here.
  }
  return total;
}

/** Partitions or shards feeding a node from its upstream streams. */
function upstreamPartitions(model: Model, node: RNode): number {
  let partitions = 0;
  for (const e of model.in.get(node.id) ?? []) {
    const source = model.nodes.get(e.source);
    if (source?.archetype !== 'buffer.stream' || typeof source.config['bufferSec'] === 'number')
      continue;
    partitions += num(source, 'shards', num(source, 'partitions', 1));
  }
  return partitions;
}

export interface PartitionedShape {
  parallelism: number;
  partitions: number;
  effective: number;
  perSubtask: number | undefined;
}

/**
 * `pool.partitioned` (D-47): parallelism = KPUs × parallelism per KPU (Kinesis Data Analytics) or task
 * instances × slots per instance (EMR Flink), capped by the upstream partitions.
 */
export function partitionedShape(model: Model, node: RNode): PartitionedShape {
  const units = num(node, 'kpus', num(node, 'taskInstances', 1));
  const parallelism = units * num(node, 'parallelismPerKpu', num(node, 'slotsPerInstance', 1));
  const partitions = upstreamPartitions(model, node);
  return {
    parallelism,
    partitions,
    effective: partitions > 0 ? Math.min(parallelism, partitions) : parallelism,
    perSubtask: capacityValue(node, 'recordsPerSubtask'),
  };
}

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
  } else if (target.archetype === 'pool.partitioned') {
    const p = partitionedShape(model, target);
    if (p.perSubtask !== undefined) rate = p.effective * p.perSubtask;
  }
  for (const out of model.out.get(target.id) ?? []) {
    const sink = model.nodes.get(out.target);
    const limit = out.mode === 'sync' && sink ? sinkLimit(sink) : undefined;
    const factor = out.calls * out.attempts;
    if (limit !== undefined && factor > 0) rate = Math.min(rate, limit / factor);
  }
  return rate;
}

const isProcessing = (node: RNode): boolean =>
  node.archetype.startsWith('buffer.') &&
  !isDeadLetter(node) &&
  typeof node.config['bufferSec'] !== 'number';

/** What a consumer takes for good, below its limit so that it can catch up (A§8.6). */
const paced = (model: Model, rate: number): number =>
  Number.isFinite(rate)
    ? rate * model.assumption('queue.consumerDrainCap', 0.95)
    : Number.POSITIVE_INFINITY;

/**
 * The pace of each reader of a stream, by its connection, in messages of the stream a second. Every reader has its own
 * place in the stream, so a slow one falls behind alone. A reader that only takes a part moves through it faster.
 */
export function readerRates(model: Model, node: RNode): Map<string, number> {
  if (node.archetype !== 'buffer.stream' || !isProcessing(node)) return new Map();
  return new Map(
    (model.out.get(node.id) ?? []).map((e) => {
      const part = (e.carries.write ? e.share.write : 0) * e.calls * e.attempts;
      const rate = part > 0 ? consumerRate(model, e) / part : Number.POSITIVE_INFINITY;
      return [e.id, paced(model, rate)];
    }),
  );
}

/**
 * Drain rate μ of a processing buffer (A§8.6): queues add competing consumers, a stream is as far as its slowest reader,
 * capped at the drain-cap share. Undefined for dead-letter and delivery buffers; 0 with no consumer; Infinity when no
 * consumer has a modelled limit.
 */
export function drainRate(model: Model, node: RNode): number | undefined {
  if (!isProcessing(node)) return undefined;
  const out = model.out.get(node.id) ?? [];
  if (out.length === 0) return 0;
  if (node.archetype === 'buffer.stream')
    return [...readerRates(model, node).values()].reduce((a, b) => Math.min(a, b));
  return paced(
    model,
    // A message that is several items of work, such as a file of records, is drained that much slower.
    out
      .map((e) => (e.calls > 0 ? consumerRate(model, e) / e.calls : consumerRate(model, e)))
      .reduce((a, b) => a + b, 0),
  );
}

export interface StoreShape {
  vcpu: number;
  muRead: number;
  muWrite: number;
  /** Readers of the primary's instance class: a Multi-AZ DB cluster's standbys, or an Aurora cluster's readers. */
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
  const chosen = num(node, 'readReplicas', 0);
  // Aurora's readers have the writer's class, and any of them can take over. After a zone loss one of the servers that
  // are left writes, and the others read.
  const standbys = isAurora(node.spec)
    ? Math.max(0, node.fault?.loss ? surviving(node, 1 + chosen) - 1 : chosen - promoted)
    : Math.max(0, (node.deployment?.readableInstancesPerNode ?? 1) - 1 - promoted);
  const replicas = isAurora(node.spec) ? 0 : surviving(node, chosen);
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
/** Whole billing blocks of an item. A size is a quotient, so 4 KB may come out a hair above 4 and is still one block. */
const blocksOf = (kb: number, blockKB: number): number => Math.ceil(kb / blockKB - 1e-9);

export function dynamoUnits(node: RNode, inflow: Flow, fallbackKB: number): DynamoUnits {
  const configured = node.config['itemSizeKB'];
  // Reads and writes are billed by their own size: small usage records do not shrink a 4 KB read, or grow with it.
  const sizeKB = (bytes: number, requests: number): number =>
    typeof configured === 'number'
      ? configured
      : requests > 0 && bytes > 0
        ? bytes / requests / 1024
        : fallbackKB;
  const readKB = sizeKB(inflow.bytes - inflow.writeBytes, inflow.read);
  const writeKB = sizeKB(inflow.writeBytes, inflow.write);
  const ts = num(node, 'transactionalShare', 0);
  const gsi = num(node, 'gsiCount', 0);
  const strong = node.config['readConsistency'] === 'strong';
  const readBlocks = blocksOf(readKB, 4);
  const rruPerRead = readBlocks * (strong ? 1 : 0.5) * (1 - ts) + readBlocks * 2 * ts;
  const wruBasePerWrite = blocksOf(writeKB, 1) * (1 + ts);
  const wruPerWrite = wruBasePerWrite * (1 + gsi);
  return {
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
  // D-47: one SQS component; FIFO limits apply only when queueType is fifo.
  const fifo =
    node.config['queueType'] !== 'fifo'
      ? undefined
      : node.config['highThroughput'] === true
        ? capacityValue(node, 'highThroughput')
        : capacityValue(node, 'throughput');
  if (fifo !== undefined)
    quota(
      'throughput',
      m,
      fifo,
      node.config['highThroughput'] === true
        ? 'messages/s ÷ high-throughput FIFO limit'
        : 'messages/s ÷ FIFO throughput',
    );
  const onDemand = str(node, 'capacityMode', 'provisioned') !== 'provisioned';
  const consumerCount = Math.max(1, (model.out.get(node.id) ?? []).length);
  const shardRecords = onDemand ? undefined : capacityValue(node, 'shardRecords');
  if (onDemand) {
    const write = capacityValue(node, 'onDemandWriteBytes');
    const read = capacityValue(node, 'onDemandReadBytes');
    if (write !== undefined)
      quota('onDemandWriteBytes', inflow.bytes, write, 'bytes/s ÷ on-demand write ceiling');
    if (read !== undefined)
      quota(
        'onDemandReadBytes',
        inflow.bytes * consumerCount,
        read,
        `bytes/s × ${consumerCount} consumer(s) ÷ on-demand read ceiling`,
      );
  }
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
  const perBroker = capacityValue(node, 'partitionsPerBroker');
  if (perBroker !== undefined) {
    const brokers = surviving(node, num(node, 'brokers', 2));
    const replicas = num(node, 'partitions', 1) * num(node, 'replicationFactor', 1);
    quota(
      'partitions',
      replicas,
      brokers * perBroker,
      'partitions × replication factor ÷ (brokers × recommended partitions per broker)',
    );
  }
  const ingress = capacityValue(node, 'brokerIngressBytes');
  const egress = capacityValue(node, 'brokerEgressBytes');
  if (ingress !== undefined || egress !== undefined) {
    const brokers = surviving(node, num(node, 'brokers', 3));
    if (ingress !== undefined)
      quota(
        'brokerIngressBytes',
        inflow.bytes,
        brokers * ingress,
        'bytes/s ÷ (brokers × ingress per broker)',
      );
    if (egress !== undefined)
      quota(
        'brokerEgressBytes',
        inflow.bytes * consumerCount,
        brokers * egress,
        `bytes/s × ${consumerCount} consumer(s) ÷ (brokers × egress per broker)`,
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

/** D-47 dimensions that sit beside an archetype's own: connections, quotas, memory and throughput limits. */
function extraDims(
  model: Model,
  node: RNode,
  prop: Propagation,
  inflow: { read: number; write: number; bytes: number },
  dims: Dimension[],
): void {
  const lambda = inflow.read + inflow.write;
  const law = (
    dim: string,
    rate: number,
    cap: number,
    expression: string,
    inputs: Dimension['inputs'],
    loadIndependent = false,
  ) =>
    dims.push({
      dim,
      capacity: cap,
      util: frac(rate, cap),
      formulaId: 'util.law',
      expression,
      inputs,
      ...(loadIndependent ? { loadIndependent } : {}),
    });
  if (node.archetype === 'store.primaryReplica') {
    const max = maxConnections(model, node);
    if (max !== undefined) {
      const open = storeConnections(model, node, prop);
      dims.push({
        dim: 'connections',
        loadIndependent: true,
        capacity: max,
        util: frac(open, max),
        formulaId: 'cap.connections',
        expression: `client connections ÷ max_connections = ${fmt(open)} ÷ ${fmt(max)}`,
        inputs: { connections: open, maxConnections: max },
      });
    }
  }
  if (node.archetype === 'cache.distributed') {
    const perCluster = capacityValue(node, 'nodesPerCluster');
    if (perCluster !== undefined) {
      const count = num(node, 'shards', 1) * (1 + num(node, 'replicasPerShard', 0));
      law(
        'clusterNodes',
        count,
        perCluster,
        `nodes ÷ cluster limit = ${fmt(count)} ÷ ${fmt(perCluster)}`,
        { nodes: count, limit: perCluster },
        true,
      );
    }
  }
  if (node.archetype === 'router.fanout') {
    const fifo = capacityValue(node, 'fifoTopic');
    if (fifo !== undefined && node.config['topicType'] === 'fifo')
      law(
        'fifoTopic',
        lambda,
        fifo,
        `messages/s ÷ FIFO topic limit = ${fmt(lambda)} ÷ ${fmt(fifo)}`,
        { lambda, limit: fifo },
      );
    const invocations = capacityValue(node, 'invocations');
    if (invocations !== undefined) {
      let total = 0;
      for (const id of model.nodeIds) {
        const other = model.nodes.get(id);
        if (other?.variant.id !== node.variant.id) continue;
        total += flowOf(prop, id) * (model.out.get(id) ?? []).length;
      }
      law(
        'invocations',
        total,
        invocations,
        `Σ events × matched targets ÷ invocation throttle = ${fmt(total)} ÷ ${fmt(invocations)}`,
        { invocationsPerSec: total, throttle: invocations },
      );
    }
  }
  if (node.archetype === 'store.requestUnits' && node.config['capacityMode'] === 'provisioned') {
    const reads = capacityValue(node, 'accountReads');
    const writes = capacityValue(node, 'accountWrites');
    let rcu = 0;
    let wcu = 0;
    for (const id of model.nodeIds) {
      const other = model.nodes.get(id);
      if (
        other?.archetype !== 'store.requestUnits' ||
        other.config['capacityMode'] !== 'provisioned'
      )
        continue;
      const d = dynamoUnits(other, prop.nodeIn.get(id) ?? zeroFlow(), 1);
      rcu += d.rru;
      wcu += d.wru;
    }
    if (reads !== undefined)
      law(
        'accountReads',
        rcu,
        reads,
        `Σ provisioned RCU ÷ account limit = ${fmt(rcu)} ÷ ${fmt(reads)}`,
        { rcu, limit: reads },
      );
    if (writes !== undefined)
      law(
        'accountWrites',
        wcu,
        writes,
        `Σ provisioned WCU ÷ account limit = ${fmt(wcu)} ÷ ${fmt(writes)}`,
        { wcu, limit: writes },
      );
  }
  if (
    node.archetype === 'pool.instances' &&
    node.capacity.some((c) => c.formulaId === 'search.knnMemory')
  ) {
    const vectors = num(node, 'vectorCount', 0);
    const memoryGB = node.tier?.memoryGB;
    if (vectors > 0 && memoryGB !== undefined) {
      const d = num(node, 'vectorDimensions', 0);
      const m = num(node, 'hnswM', 16);
      const nodes = Math.max(1, num(node, 'replicas', 1));
      const need = (1.1 * (4 * d + 8 * m) * vectors) / nodes;
      const ram = memoryGB * GIB;
      const heap = Math.min(ram / 2, 32 * GIB);
      const graphs = (ram - heap) / 2;
      dims.push({
        dim: 'vectorMemory',
        capacity: graphs,
        util: frac(need, graphs),
        formulaId: 'search.knnMemory',
        expression: `1.1 × (4 × ${fmt(d)} + 8 × ${fmt(m)}) × vectors ÷ nodes ÷ k-NN graph memory = ${fmt(need)} ÷ ${fmt(graphs)} bytes`,
        inputs: { vectors, dimensions: d, hnswM: m, dataNodes: nodes, graphBytes: graphs },
      });
    }
  }
}

/** Every capacity dimension of a node at one propagation (A§8.7 table), in a fixed order. */
export function nodeLoad(model: Model, node: RNode, prop: Propagation): NodeLoad {
  const inflow = prop.nodeIn.get(node.id) ?? zeroFlow();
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
      const pool = quotaPoolOf(node);
      let shared = 0;
      for (const id of model.nodeIds) {
        const other = model.nodes.get(id);
        if (!other) continue;
        const sameQuota = pool
          ? quotaPoolOf(other) === pool
          : other.variant.family === node.variant.family && other.archetype === node.archetype;
        if (!sameQuota) continue;
        shared += flowOf(prop, id);
      }
      const over = pool ? `every ${pool} quota node` : `every ${node.variant.family} node`;
      dims.push({
        dim: 'requests',
        capacity: account,
        util: frac(shared, account),
        formulaId: 'util.law',
        expression: `Σ λ over ${over} ÷ account quota = ${fmt(shared)} ÷ ${fmt(account)}`,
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
    case 'cache.edge': {
      const rps = capacityValue(node, 'requests');
      const bytes = capacityValue(node, 'bytesOut');
      if (rps !== undefined)
        dims.push({
          dim: 'requests',
          capacity: rps,
          util: frac(lambda, rps),
          formulaId: 'util.law',
          expression: `λ ÷ requests/s per distribution = ${fmt(lambda)} ÷ ${fmt(rps)}`,
          inputs: { lambda, distributionRps: rps },
        });
      if (bytes !== undefined)
        dims.push({
          dim: 'bytesOut',
          capacity: bytes,
          util: frac(inflow.bytes, bytes),
          formulaId: 'util.law',
          expression: `bytes/s ÷ transfer rate per distribution = ${fmt(inflow.bytes)} ÷ ${fmt(bytes)}`,
          inputs: { bytesPerSec: inflow.bytes, distributionBytesPerSec: bytes },
        });
      break;
    }
    case 'router.connections': {
      const connections = num(node, 'connections', 0);
      const lifetime = num(node, 'connectionDurationSec', 3600);
      const pool = quotaPoolOf(node);
      const quota = capacityValue(node, 'requests');
      if (quota !== undefined) {
        let shared = lambda;
        if (pool) {
          shared = 0;
          for (const id of model.nodeIds) {
            const other = model.nodes.get(id);
            if (other && quotaPoolOf(other) === pool) shared += flowOf(prop, id);
          }
        }
        dims.push({
          dim: 'messages',
          capacity: quota,
          util: frac(shared, quota),
          formulaId: 'util.law',
          expression: pool
            ? `Σ messages/s over every ${pool} quota node ÷ account quota = ${fmt(shared)} ÷ ${fmt(quota)}`
            : `inbound messages/s ÷ account quota = ${fmt(shared)} ÷ ${fmt(quota)}`,
          inputs: { messagesPerSec: shared, quota },
        });
      }
      const concurrent = capacityValue(node, 'concurrentConnections');
      if (concurrent !== undefined)
        dims.push({
          dim: 'connections',
          loadIndependent: true,
          capacity: concurrent,
          util: frac(connections, concurrent),
          formulaId: 'cap.connections',
          expression: `concurrent connections ÷ ceiling = ${fmt(connections)} ÷ ${fmt(concurrent)}`,
          inputs: { connections, ceiling: concurrent },
        });
      const fresh = capacityValue(node, 'newConnections');
      const rate = lifetime > 0 ? connections / lifetime : 0;
      if (fresh !== undefined)
        dims.push({
          dim: 'newConnections',
          loadIndependent: true,
          capacity: fresh,
          util: frac(rate, fresh),
          formulaId: 'cap.connections',
          expression: `connections ÷ lifetime ÷ connect quota = ${fmt(connections)} ÷ ${fmt(lifetime)} ÷ ${fmt(fresh)}`,
          inputs: { connections, lifetimeSec: lifetime, connectQuota: fresh },
        });
      break;
    }
    case 'pool.partitioned': {
      const p = partitionedShape(model, node);
      if (p.perSubtask === undefined) break;
      const capRate = p.effective * p.perSubtask;
      dims.push({
        dim: 'records',
        capacity: capRate,
        util: frac(lambda, capRate),
        formulaId: 'cap.partitioned',
        expression: `λ ÷ (min(parallelism ${fmt(p.parallelism)}, partitions ${fmt(p.partitions)}) × records/s per subtask) = ${fmt(lambda)} ÷ (${fmt(p.effective)} × ${fmt(p.perSubtask)})`,
        inputs: {
          lambda,
          parallelism: p.parallelism,
          partitions: p.partitions,
          perSubtask: p.perSubtask,
        },
      });
      break;
    }
    default:
      break;
  }
  extraDims(model, node, prop, inflow, dims);
  // The unit pass feeds the per-RPS ceiling search: a dimension that does not grow with traffic has no β.
  if (prop.unit) load.dims = dims.filter((d) => !d.loadIndependent);

  for (const d of load.dims) {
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
