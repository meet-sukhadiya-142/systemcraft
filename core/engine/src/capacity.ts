import type { Health } from '@systemcraft/domain';
import type { Model, Propagation, RNode } from './model.js';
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

export interface StoreShape {
  vcpu: number;
  muRead: number;
  muWrite: number;
  readers: number;
  replicaOps: number;
  applyFactor: number;
  writeExtraMs: number;
}

export function storeShape(node: RNode, model: Model): StoreShape {
  const vcpu = node.tier?.vcpu ?? 2;
  const chart = capacityValue(node, 'ops');
  const muRead = chart ?? vcpu * model.assumption('rdbms.readsPerVcpu', 500);
  const muWrite = chart ?? vcpu * model.assumption('rdbms.writesPerVcpu', 150);
  const standbyReaders = Math.max(0, (node.deployment?.readableInstancesPerNode ?? 1) - 1);
  return {
    vcpu,
    muRead,
    muWrite,
    readers: num(node, 'readReplicas', 0) + standbyReaders,
    replicaOps: capacityValue(node, 'replicaOps') ?? muRead,
    applyFactor: model.assumption('rdbms.replicaApplyFactor', 0.25),
    writeExtraMs: (node.deployment?.writeLatencyExtraMs ?? 0) + (node.latency.lfWriteExtraMs ?? 0),
  };
}

export interface CacheShape {
  shards: number;
  opsPerShard: number;
  replicas: number;
  readFromReplica: boolean;
  hitRatio: number;
}

export function cacheShape(node: RNode): CacheShape {
  return {
    shards: num(node, 'shards', 1),
    opsPerShard: capacityValue(node, 'ops') ?? 0,
    replicas: num(node, 'replicasPerShard', 0),
    readFromReplica: node.config['readFromReplica'] === true,
    hitRatio: num(node, 'hitRatio', 0),
  };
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
      const cap = p.replicas * p.perInstance;
      dims.push({
        dim: 'cpu',
        capacity: cap,
        util: frac(lambda, cap),
        formulaId: 'cap.pool',
        expression: `λ ÷ (replicas × vCPU × 1,000 ÷ cpuMs) = ${fmt(lambda)} ÷ (${p.replicas} × ${fmt(p.perInstance)})`,
        inputs: {
          lambda,
          replicas: p.replicas,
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
        if (other?.variant.id !== node.variant.id) continue;
        const f = prop.nodeIn.get(id);
        shared += (f?.read ?? 0) + (f?.write ?? 0);
      }
      dims.push({
        dim: 'requests',
        capacity: account,
        util: frac(shared, account),
        formulaId: 'util.law',
        expression: `Σ λ over every ${node.variant.id} node ÷ account quota = ${fmt(shared)} ÷ ${fmt(account)}`,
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
      const primary =
        s.muRead === s.muWrite
          ? frac(inflow.write + readsOnPrimary, s.muWrite)
          : addFrac(frac(inflow.write, s.muWrite), frac(readsOnPrimary, s.muRead));
      dims.push({
        dim: 'cpu',
        capacity: s.muWrite,
        util: primary,
        formulaId: 'util.primaryReplica',
        expression: `λw ÷ μw + λr,primary ÷ μr = ${fmt(inflow.write)} ÷ ${fmt(s.muWrite)} + ${fmt(readsOnPrimary)} ÷ ${fmt(s.muRead)}`,
        inputs: {
          writeRps: inflow.write,
          primaryReadRps: readsOnPrimary,
          muWrite: s.muWrite,
          muRead: s.muRead,
        },
      });
      if (s.readers > 0) {
        dims.push({
          dim: 'replica',
          capacity: s.readers * s.replicaOps,
          util: frac(
            inflow.read + s.applyFactor * s.readers * inflow.write,
            s.readers * s.replicaOps,
          ),
          formulaId: 'util.primaryReplica',
          expression: `(λr ÷ n) ÷ μr + ${fmt(s.applyFactor)} × λw ÷ μw = (${fmt(inflow.read)} ÷ ${s.readers}) ÷ ${fmt(s.replicaOps)} + ${fmt(s.applyFactor)} × ${fmt(inflow.write)} ÷ ${fmt(s.replicaOps)}`,
          inputs: {
            readRps: inflow.read,
            readers: s.readers,
            writeRps: inflow.write,
            replicaOps: s.replicaOps,
            applyFactor: s.applyFactor,
          },
        });
      }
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

export function healthOf(node: RNode, load: NodeLoad): Health {
  const work = load.read + load.write + (load.opsPerSec ?? 0);
  if (work <= 0) return 'idle';
  if (!load.binding || node.archetype === 'source') return 'elastic';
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

/** `latency.node`: L = L_f + S + W_q (M/M/c) or L = L_f (delay). Infinity stands for unstable. */
export function nodeLatency(model: Model, node: RNode, load: NodeLoad): NodeLatency {
  const lf = node.latency.lfMs;
  if (node.archetype === 'pool.instances') {
    const p = poolShape(node);
    const io = num(node, 'ioOverheadMs', 0);
    const lambda = (load.read + load.write) / p.replicas;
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
  if (node.archetype === 'cache.distributed') {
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
      const replica = load.dims.find((d) => d.dim === 'replica');
      const rho = replica ? fracValue(replica.util) : 0;
      const sRep = (1000 * c) / s.replicaOps;
      const lambdaRep = rho === 'unbounded' ? Number.POSITIVE_INFINITY : rho * s.replicaOps;
      const rq = erlangC(c, lambdaRep, sRep);
      replicaWait = rq.waitMs;
      read = lf + sRep + rq.waitMs;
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
