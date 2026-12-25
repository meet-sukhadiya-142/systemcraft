import type { ArchitectureDoc, Bundles, NodeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { bundles, i1, run, valid } from './helpers.js';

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

/** Bundles where one pending variant has a test-only benchmark, to exercise its engine model. */
function benchmarked(
  variant: string,
  latencyMs: number,
  capacity: Bundles['catalog']['capacity'] = [],
): Bundles {
  return {
    ...bundles,
    catalog: {
      ...bundles.catalog,
      variants: bundles.catalog.variants.map((v) => {
        if (v.id !== variant) return v;
        return {
          ...v,
          pendingBenchmarks: [],
          latency: { lfMs: latencyMs, model: 'delay' as const },
        };
      }),
      capacity: [...bundles.catalog.capacity, ...capacity],
    },
  };
}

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

describe('D-47 pending benchmarks', () => {
  it('refuses a variant whose latency AWS does not publish, rather than assume one', () => {
    const doc = i1();
    doc.nodes.push({
      id: 'ga',
      type: 'dns',
      variant: 'dns.globalAccelerator',
      label: 'GA',
      config: {},
    });
    const result = evaluate({ doc }, bundles);
    expect(result.valid).toBe(false);
    expect(result.issues.find((i) => i.nodeId === 'ga')?.message).toMatch(
      /labelled benchmark is needed/,
    );
  });

  it('caps Kinesis Data Analytics parallelism at the shards it reads, once benchmarked', () => {
    const b = benchmarked('streamProcessor.flink', 1, [
      {
        variant: 'streamProcessor.flink',
        dimension: 'recordsPerSubtask',
        value: 1000,
        unit: 'records/s',
        scope: 'instance',
        sourceType: 'benchmark_assumption',
        rationale: 'test-only benchmark',
        retrievedAt: '2026-12-25',
      },
    ]);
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
          id: 'kda',
          type: 'streamProcessor',
          variant: 'streamProcessor.flink',
          label: 'KDA',
          config: { kpus: 8 },
        },
      ],
      [
        { source: 'app', target: 'events', mode: 'async', carries: 'writes' },
        { source: 'events', target: 'kda', mode: 'async', carries: 'writes' },
      ],
    );
    const result = valid(evaluate({ doc }, b));
    // 8 KPUs × 1 = 8 subtasks, but only 2 shards: 2 × 1,000 records/s.
    expect(metrics(result, 'kda').capacity['records']).toBe(2000);
    expect(lines(result, 'kda').map((l) => l.priceRefs[0].priceId)).toEqual([
      'aws.flink.kpuHours',
      'aws.flink.runningStorage',
    ]);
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
    expect(aurora({})).toEqual(['aws.rds.auroraMysql.db.r6g.large', 'aws.rds.auroraMysql.storage']);
    expect(aurora({ storageConfiguration: 'standard' })).toEqual([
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
