import type { ArchitectureDoc, Bundles, NodeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { bundles, i1, run } from './helpers.js';

// D-47 palette: the 36 components of the AWS reference, with their new limits, prices and engine models.

type EdgeInput = Pick<ArchitectureDoc['edges'][number], 'source' | 'target' | 'mode'> &
  Partial<ArchitectureDoc['edges'][number]>;

const add = (doc: ArchitectureDoc, nodes: NodeSpec[], edges: EdgeInput[]): ArchitectureDoc => {
  doc.nodes.push(...nodes);
  for (const e of edges)
    doc.edges.push({
      id: `${e.source}__${e.target}`,
      carries: 'auto',
      ...e,
    } as ArchitectureDoc['edges'][number]);
  return doc;
};
const metrics = (result: ReturnType<typeof run>, id: string) => {
  const m = result.regimes.baseline.nodes[id];
  if (!m) throw new Error(`no metrics for ${id}`);
  return m;
};
const lines = (result: ReturnType<typeof run>, nodeId: string) =>
  result.cost.status === 'AVAILABLE' ? result.cost.lines.filter((l) => l.nodeId === nodeId) : [];

describe('D-47 aliases and removed components', () => {
  it('evaluates a node saved with a retired variant as its replacement and says so', () => {
    const doc = add(
      i1(),
      [
        { id: 'q', type: 'queue', variant: 'queue.sqsFifo', label: 'Q', config: {} },
        {
          id: 'w',
          type: 'worker',
          variant: 'worker.fargate',
          label: 'W',
          tier: 'worker',
          config: {},
        },
      ],
      [
        { source: 'app', target: 'q', mode: 'async', carries: 'writes' },
        { source: 'q', target: 'w', mode: 'async', carries: 'writes' },
      ],
    );
    const result = run(doc);
    const renamed = result.issues.find((i) => i.code === 'I_VARIANT_RENAMED');
    expect(renamed).toMatchObject({ severity: 'info', nodeId: 'q' });
    // The alias carries queueType fifo, so the FIFO limit applies.
    expect(metrics(result, 'q').capacity['throughput']).toBe(3000);
  });

  it('refuses a component the reference removed', () => {
    const doc = i1();
    doc.nodes.push({ id: 'mail', type: 'email', variant: 'email.ses', label: 'Mail', config: {} });
    const result = evaluate({ doc }, bundles);
    expect(result.valid).toBe(false);
    expect(result.issues.find((i) => i.nodeId === 'mail')?.code).toBe('E_UNKNOWN_TYPE');
  });
});

describe('D-47 labelled benchmarks', () => {
  it('refuses a variant flagged as waiting for a benchmark, rather than assume a figure', () => {
    const flagged: Bundles = {
      ...bundles,
      catalog: {
        ...bundles.catalog,
        variants: bundles.catalog.variants.map((v) =>
          v.id === 'dns.globalAccelerator' ? { ...v, pendingBenchmarks: ['latency' as const] } : v,
        ),
      },
    };
    const doc = i1();
    doc.nodes.push({
      id: 'ga',
      type: 'dns',
      variant: 'dns.globalAccelerator',
      label: 'GA',
      config: {},
    });
    const result = evaluate({ doc }, flagged);
    expect(result.valid).toBe(false);
    expect(result.issues.find((i) => i.nodeId === 'ga')?.message).toMatch(
      /labelled benchmark is needed/,
    );
  });

  it('evaluates Memcached on the chart node rates and DAX at 0.5 ms', () => {
    const cacheWith = (variant: string, tier: string) => {
      const doc = i1();
      Object.assign(
        doc.nodes.find((n) => n.id === 'cache')!,
        { type: 'cache', variant, tier, config: { hitRatio: 0.75 } },
      );
      return metrics(run(doc), 'cache');
    };
    expect(cacheWith('cache.memcached', 'memcached.m7g.large').capacity['ops']).toBe(30000);
    expect(cacheWith('cache.dax', 'dax.t3.medium').latencyMs.read).toBe(0.5);
  });

  it('caps Kinesis Data Analytics and EMR parallelism at the shards they read', () => {
    const processor = (variant: string, config: Record<string, unknown>, tier?: string) => {
      const doc = add(
        i1(),
        [
          {
            id: 'events',
            type: 'stream',
            variant: 'stream.kinesis',
            label: 'Events',
            config: { shards: 2 },
          },
          {
            id: 'sp',
            type: 'streamProcessor',
            variant,
            label: 'SP',
            ...(tier ? { tier } : {}),
            config,
          },
        ],
        [
          { source: 'app', target: 'events', mode: 'async', carries: 'writes' },
          { source: 'events', target: 'sp', mode: 'async', carries: 'writes' },
        ],
      );
      return run(doc);
    };
    const kda = processor('streamProcessor.flink', { kpus: 8 });
    // 8 subtasks, 2 shards: 2 × 50 records/s (Vetora's 20 ms per record).
    expect(metrics(kda, 'sp').capacity['records']).toBe(100);
    expect(metrics(kda, 'sp').latencyMs.write).toBe(20);
    const emr = processor(
      'streamProcessor.emrFlink',
      { taskInstances: 8, slotsPerInstance: 2 },
      'emr.m7g.xlarge',
    );
    expect(metrics(emr, 'sp').capacity['records']).toBe(200);
    expect(lines(emr, 'sp').map((l) => l.priceRefs[0].priceId)).toEqual(
      expect.arrayContaining(['aws.emr.m7g.xlarge', 'chart.vm.m7g.xlarge']),
    );
  });

  it('adds no latency for Global Accelerator (a labelled lower bound)', () => {
    const doc = add(
      i1(),
      [{ id: 'ga', type: 'dns', variant: 'dns.globalAccelerator', label: 'GA', config: {} }],
      [{ source: 'client', target: 'ga', mode: 'sync', carries: 'both' }],
    );
    expect(metrics(run(doc), 'ga').latencyMs.read).toBe(0);
  });
});

describe('D-47 quotas and connections', () => {
  it('a WebSocket API shares the account 10,000 RPS quota with the HTTP API', () => {
    const base = run(i1());
    const doc = add(
      i1(),
      [
        {
          id: 'ws',
          type: 'realtime',
          variant: 'realtime.websocket',
          label: 'WS',
          config: { connections: 1000 },
        },
      ],
      [{ source: 'client', target: 'ws', mode: 'sync', carries: 'both' }],
    );
    const result = run(doc);
    const offered = (id: string) =>
      metrics(result, id).offered.readRps + metrics(result, id).offered.writeRps;
    expect(offered('ws')).toBeGreaterThan(0);
    const pooled = (offered('gw') + offered('ws')) / 10000;
    expect(metrics(result, 'gw').utilisation['requests']).toBeCloseTo(pooled, 12);
    expect(metrics(result, 'ws').utilisation['messages']).toBeCloseTo(pooled, 12);
    // The client splits its traffic over both entries, so the pooled total equals the HTTP API alone before.
    expect(metrics(base, 'gw').utilisation['requests']).toBeCloseTo(pooled, 12);
    // 1,000 connections against the 3,600,000 ceiling; 1,000 ÷ 7,200 s new connections/s against 500.
    expect(metrics(result, 'ws').utilisation['connections']).toBeCloseTo(1000 / 3600000, 12);
    expect(metrics(result, 'ws').utilisation['newConnections']).toBeCloseTo(1000 / 7200 / 500, 12);
  });

  it('PostgreSQL default max_connections bounds the client pools (sql.small: 4 GiB → 415)', () => {
    const result = run(i1());
    expect(metrics(result, 'db').capacity['connections']).toBe(415);
    // Four app tasks × 10 pooled connections each; the cache-aside misses use the app's connections.
    expect(metrics(result, 'db').utilisation['connections']).toBeCloseTo(40 / 415, 12);
  });
});

describe('D-47 limits and prices', () => {
  it('CloudFront is bounded by 250,000 RPS and 150 Gbps per distribution', () => {
    const doc = add(
      i1(),
      [{ id: 'cdn', type: 'cdn', variant: 'cdn.cloudfront', label: 'CDN', config: {} }],
      [{ source: 'client', target: 'cdn', mode: 'sync', carries: 'reads' }],
    );
    expect(metrics(run(doc), 'cdn').capacity).toMatchObject({
      requests: 250000,
      bytesOut: 18750000000,
    });
  });

  it('SQS FIFO high-throughput mode raises the limit from 3,000 to 700,000 messages/s', () => {
    const fifo = (config: Record<string, unknown>) => {
      const doc = add(
        i1(),
        [
          { id: 'q', type: 'queue', variant: 'queue.sqs', label: 'Q', config },
          {
            id: 'w',
            type: 'worker',
            variant: 'worker.fargate',
            label: 'W',
            tier: 'worker',
            config: {},
          },
        ],
        [
          { source: 'app', target: 'q', mode: 'async', carries: 'writes' },
          { source: 'q', target: 'w', mode: 'async', carries: 'writes' },
        ],
      );
      const result = run(doc);
      return {
        limit: metrics(result, 'q').capacity['throughput'],
        price: lines(result, 'q')[0]?.priceRefs[0].priceId,
      };
    };
    expect(fifo({})).toEqual({ limit: undefined, price: 'chart.queue' });
    expect(fifo({ queueType: 'fifo' })).toEqual({ limit: 3000, price: 'aws.sqs.fifo.requests' });
    expect(fifo({ queueType: 'fifo', highThroughput: true }).limit).toBe(700000);
  });

  it('an edge between two AZ frames bills inter-AZ transfer out and in', () => {
    const doc = i1();
    doc.groups = [
      { id: 'az-a', kind: 'az', label: 'us-east-1a', nodeIds: ['app'] },
      { id: 'az-b', kind: 'az', label: 'us-east-1b', nodeIds: ['db'] },
    ];
    const transfer = lines(run(doc), 'app').filter(
      (l) => l.priceRefs[0].priceId === 'aws.dataTransfer.interAz',
    );
    expect(transfer).toHaveLength(1);
    expect(transfer[0]?.item).toBe('Inter-AZ transfer app → db, billed out and in');
    expect(transfer[0]?.priceRefs[0].unitPriceUsd).toBe('0.01');
  });

  it('Lambda and Lambda (Worker) allow up to 1,800 s per invocation', () => {
    for (const id of ['serverless.lambda', 'worker.lambda']) {
      expect(bundles.catalog.variants.find((v) => v.id === id)?.limits.maxDurationMs).toBe(1800000);
    }
  });

  it('the Valkey chart rate is the default; Redis OSS uses the AWS node rate', () => {
    const engine = (value: string) => {
      const doc = i1();
      const cache = doc.nodes.find((n) => n.id === 'cache');
      if (cache) cache.config = { ...cache.config, engine: value };
      return lines(run(doc), 'cache')[0]?.priceRefs[0].priceId;
    };
    expect(engine('valkey')).toBe('chart.cache.medium');
    expect(engine('redisOss')).toBe('aws.elasticache.redis.m7g.large');
  });

  it('Aurora (MySQL) bills its own SKUs, I/O-Optimized by default and Standard with I/O requests', () => {
    const aurora = (config: Record<string, unknown>) => {
      const doc = i1();
      const db = doc.nodes.find((n) => n.id === 'db');
      if (db)
        Object.assign(db, {
          type: 'rdbms',
          variant: 'rdbms.auroraMysql',
          tier: 'auroraMysql.r6g.large',
          config,
        });
      return lines(run(doc), 'db').map((l) => l.priceRefs[0].priceId);
    };
    expect(aurora({ readReplicas: 0 })).toEqual([
      'aws.rds.auroraMysql.db.r6g.large',
      'aws.rds.auroraMysql.storage',
    ]);
    expect(aurora({ readReplicas: 0, storageConfiguration: 'standard' })).toEqual([
      'aws.rds.auroraMysql.standard.db.r6g.large',
      'aws.rds.auroraMysql.standard.storage',
      'aws.rds.auroraMysql.standard.io',
    ]);
  });

  it('MSK Express brokers are limited by MBps per broker and bill data written', () => {
    const doc = add(
      i1(),
      [
        {
          id: 'k',
          type: 'stream',
          variant: 'stream.msk',
          label: 'K',
          tier: 'express.m7g.large',
          config: { brokers: 3 },
        },
        {
          id: 'w',
          type: 'worker',
          variant: 'worker.fargate',
          label: 'W',
          tier: 'worker',
          config: {},
        },
      ],
      [
        { source: 'app', target: 'k', mode: 'async', carries: 'writes' },
        { source: 'k', target: 'w', mode: 'async', carries: 'writes' },
      ],
    );
    const result = run(doc);
    expect(metrics(result, 'k').capacity).toMatchObject({
      brokerIngressBytes: 3 * 15600000,
      brokerEgressBytes: 3 * 31200000,
    });
    expect(lines(result, 'k').map((l) => l.priceRefs[0].priceId)).toEqual(
      expect.arrayContaining(['aws.msk.express.m7g.large', 'aws.msk.express.dataIn']),
    );
  });
});
