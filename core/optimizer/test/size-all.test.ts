import type { ArchitectureDoc, PolicyContext } from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { currentSizing, inputHash, sizeAll, sizingDiff } from '../src/index.js';
import { b1001, b1001Space, bundles, copy, i1, noPolicy, run, target } from './helpers.js';

const size = (doc: ArchitectureDoc, t = target(), space = b1001Space) =>
  sizeAll({ doc }, t, bundles, noPolicy, space);
const appOf = (doc: ArchitectureDoc) => {
  const app = doc.nodes.find((n) => n.id === 'app');
  return app && currentSizing(app, bundles);
};

describe('SCN-01 S-B1001 (B10-01)', () => {
  it('prices the four configurations exactly', () => {
    const costs = b1001Space[0]!.choices.map((choice) => {
      const only = [{ nodeId: 'app', choices: [choice] }];
      return size(b1001({ monthlyBudgetUsd: 100000 }), target(), only).asBuilt.input.doc;
    });
    expect(
      costs.map((doc) => {
        const { cost } = run(doc);
        return cost.status === 'AVAILABLE' && cost.totalMicroUsd;
      }),
    ).toEqual([144160000, 216240000, 288320000, 432480000]);
  });

  it('proves 3 × medium optimal at 25 ms', () => {
    const result = size(b1001());
    expect(result).toMatchObject({ status: 'OPTIMAL', coverage: 'complete', failed: [] });
    expect(result.best?.costMicroUsd).toBe(216240000);
    expect(appOf(result.asBuilt.input.doc)).toEqual({ tier: 'compute.medium', replicas: 3 });
    expect(run(result.asBuilt.input.doc).regimes.baseline.latency.e2eMs).toBeCloseTo(23.2, 2);
  });

  it('only vertical passes at 21 ms, and nothing at 20 ms', () => {
    const vertical = size(b1001({ maxLatencyMs: 21 }));
    expect(vertical.status).toBe('OPTIMAL');
    expect(appOf(vertical.asBuilt.input.doc)).toEqual({ tier: 'compute.large', replicas: 2 });
    const none = size(b1001({ maxLatencyMs: 20 }));
    expect(none).toMatchObject({ status: 'NO_SOLUTION', coverage: 'complete', best: null });
    expect(none.limiting?.map((f) => f.check)).toEqual(['latency']);
  });

  it('at $200 returns the minimum sufficient charge as built, with the budget check failed', () => {
    const result = size(b1001({ monthlyBudgetUsd: 200 }));
    expect(result).toMatchObject({ status: 'NO_SOLUTION', best: null });
    expect(appOf(result.asBuilt.input.doc)).toEqual({ tier: 'compute.medium', replicas: 3 });
    expect(result.failed).toMatchObject([{ check: 'budget', actual: 216240000, status: 'FAIL' }]);
  });

  it('of sizes that are all unstable, the least overloaded is the closest', () => {
    const doc = b1001();
    doc.workload = { ...doc.workload, rps: 10_000 };
    const result = size(doc, target({ enforceBudget: false }));
    expect(result.status).toBe('NO_SOLUTION');
    expect(appOf(result.asBuilt.input.doc)).toMatchObject({ tier: 'compute.large', replicas: 3 });
  });

  it('reaches the same cost over the full catalog ranges, without claiming a proof', () => {
    const doc = b1001();
    const result = sizeAll({ doc }, target(), bundles, noPolicy);
    expect(result).toMatchObject({ status: 'FEASIBLE_CANDIDATE', coverage: 'partial' });
    expect(result.best?.costMicroUsd).toBe(216240000);
  });
});

describe('SCN-01 whole designs', () => {
  it('sizes I1 below its original cost, with every node at a sufficient size', () => {
    const doc = i1();
    const result = sizeAll({ doc }, target({ enforceBudget: false }), bundles, noPolicy);
    expect(result.status).toBe('OPTIMAL');
    const before = run(doc).cost;
    expect(result.best?.costMicroUsd).toBeLessThan(
      before.status === 'AVAILABLE' ? before.totalMicroUsd : 0,
    );
    expect(result.asBuilt.inputHash).toBe(inputHash(result.asBuilt.input, bundles));
    expect(doc).toEqual(i1());
  });

  it('B.3 at peak has no size that fixes the gateway quota, but still a valid document', () => {
    const doc = copy<ArchitectureDoc>(b3Json);
    const result = sizeAll({ doc }, target(), bundles, noPolicy);
    expect(result).toMatchObject({ status: 'NO_SOLUTION', coverage: 'complete', best: null });
    const gateway = result.limiting?.find((f) => f.limiting?.nodeId === 'gw');
    expect(gateway).toMatchObject({ check: 'throughput', regime: 'peak', target: 0.95 });
    expect(gateway?.actual).toBeCloseTo(1.118, 6);
    // Nodes behind the order worker are sized for its real drain rate, so only the unfixable ones still fail.
    const peak = run(result.asBuilt.input.doc).regimes.peak;
    const over = Object.entries(peak?.nodes ?? {}).filter(
      ([, n]) => typeof n.rho === 'number' && n.rho > 0.95,
    );
    expect(over.map(([id]) => id).sort()).toEqual(['gw', 'stock']);
  });

  it.each([14_550, 20_000])('leaves the closest size when none is enough, at %i RPS', (rps) => {
    const doc = i1();
    doc.workload = { ...doc.workload, rps };
    const result = sizeAll({ doc }, target({ enforceBudget: false }), bundles, noPolicy);
    expect(result).toMatchObject({ status: 'NO_SOLUTION', best: null });
    expect(result.limiting?.map((f) => f.limiting?.nodeId)).toContain('db');
    const built = result.asBuilt.input.doc;
    expect(built.nodes.find((n) => n.id === 'db')?.tier).toBe('sql.large');
    // The other components are still sized for the load.
    expect(run(built).regimes.baseline.nodes['app']?.rho).toBeLessThanOrEqual(0.95);
  });

  describe('a latency target no size reaches', () => {
    /** I1 whose service also waits for an outside provider on every request. */
    const waiting = (providerMs: number, maxLatencyMs: number, rps = 1000) => {
      const doc = i1();
      doc.workload = { ...doc.workload, rps };
      doc.constraints = { ...doc.constraints, maxLatencyMs };
      doc.nodes.push({
        id: 'pay',
        type: 'compute',
        variant: 'compute.fargate',
        tier: 'compute.small',
        label: 'Provider',
        config: { replicas: 40, cpuMsPerRequest: 0.4, ioOverheadMs: providerMs },
        standsFor: 'payment',
      });
      doc.edges.push({
        id: 'app__pay',
        source: 'app',
        target: 'pay',
        mode: 'sync',
        carries: 'both',
        share: { read: 1, write: 1 },
      });
      const built = sizeAll({ doc }, target({ enforceBudget: false }), bundles, noPolicy).asBuilt
        .input.doc;
      const { cost, regimes } = run(built);
      if (cost.status !== 'AVAILABLE') throw new Error('no cost');
      return { cost: cost.totalMicroUsd, app: regimes.baseline.nodes['app']!, built };
    };

    it('buys no speed that does not get there: the cheapest sizes that carry the load stay', () => {
      const missed = waiting(300, 150);
      expect(missed.cost).toBe(waiting(300, 5000).cost);
      expect(missed.app.rho).toBeGreaterThan(0.5);
      expect(missed.app.rho).toBeLessThanOrEqual(0.95);
    });

    it('still buys speed that gets there', () => {
      const latency = ({ built }: ReturnType<typeof waiting>) =>
        Number(run(built).regimes.baseline.latency.e2eMs);
      const relaxed = waiting(20, 5000);
      const limit = latency(relaxed) - 3;
      const tight = waiting(20, limit);
      expect(latency(tight)).toBeLessThanOrEqual(limit);
      expect(tight.cost).toBeGreaterThan(relaxed.cost);
    });

    it('a design that cannot carry the load keeps the closest size, slow or not', () => {
      const built = waiting(300, 150, 20_000).built;
      expect(built.nodes.find((n) => n.id === 'db')?.tier).toBe('sql.large');
    });
  });

  it('adds no replicas that do not bring the closest size any closer', () => {
    const doc = i1();
    doc.workload = { ...doc.workload, rps: 20_000 };
    const at = (replicas?: number) => {
      const built = sizeAll({ doc }, target({ enforceBudget: false }), bundles, noPolicy).asBuilt
        .input.doc;
      const db = built.nodes.find((n) => n.id === 'db')!;
      if (replicas !== undefined) db.config = { ...db.config, readReplicas: replicas };
      return {
        replicas: Number(db.config['readReplicas']),
        rho: Number(run(built).regimes.baseline.nodes['db']?.rho),
      };
    };
    const chosen = at();
    expect(chosen.replicas).toBeGreaterThan(0);
    expect(at(chosen.replicas + 1).rho).toBe(chosen.rho);
    expect(at(chosen.replicas - 1).rho).toBeGreaterThan(chosen.rho);
  });

  it('sizes a cache for the writes a queue worker makes behind it', () => {
    // Every write of the worker clears a cache entry, so the cache is sized after the worker (A§8.5).
    const doc = i1();
    const { defaults } = bundles.catalog.variants.find((v) => v.id === 'worker.fargate')!;
    doc.workload = { ...doc.workload, rps: 9_000, readShare: 0.4 };
    doc.nodes.push(
      { id: 'q', type: 'queue', variant: 'queue.sqs', label: 'Orders', config: {} },
      {
        id: 'w',
        type: 'worker',
        variant: 'worker.fargate',
        label: 'Order worker',
        tier: 'worker',
        config: { ...defaults },
      },
    );
    doc.edges = doc.edges.map((e) =>
      e.source === 'app' && e.target === 'db' ? { ...e, target: 'q', mode: 'async' } : e,
    );
    doc.edges.push(
      { id: 'q__w', source: 'q', target: 'w', mode: 'async', carries: 'writes' },
      { id: 'w__db', source: 'w', target: 'db', mode: 'sync', carries: 'writes' },
    );
    const result = sizeAll({ doc }, target({ enforceBudget: false }), bundles, noPolicy);
    const { regimes } = run(result.asBuilt.input.doc);
    expect(Number(regimes.baseline.nodes['cache']?.rho)).toBeLessThanOrEqual(0.95);
    expect(result.limiting?.map((f) => f.limiting?.nodeId) ?? []).not.toContain('cache');
  });

  it('names as limiting only what is still overloaded in the design it returns', () => {
    const result = sizeAll({ doc: copy<ArchitectureDoc>(b3Json) }, target(), bundles, noPolicy);
    const { regimes } = run(result.asBuilt.input.doc);
    expect(result.limiting).not.toHaveLength(0);
    for (const { regime, limiting } of result.limiting ?? [])
      expect(Number(regimes[regime!]?.nodes[limiting!.nodeId]?.rho)).toBeGreaterThan(0.95);
  });

  it('leaves the closest size over budget too: money does not make an overload better', () => {
    const doc = i1();
    doc.workload = { ...doc.workload, rps: 20_000 };
    doc.constraints = { ...doc.constraints, monthlyBudgetUsd: 1 };
    const built = sizeAll({ doc }, target(), bundles, noPolicy).asBuilt.input.doc;
    expect(built.nodes.find((n) => n.id === 'db')?.tier).toBe('sql.large');
  });

  it.each([1000, 2300, 3000])('matches the complete enumeration of I1 at %i RPS', (rps) => {
    const doc = i1();
    doc.workload = { ...doc.workload, rps };
    const locks = doc.nodes
      .filter((n) => n.id !== 'app' && n.id !== 'db')
      .flatMap((n) => [
        { nodeId: n.id, what: 'count' as const },
        { nodeId: n.id, what: 'tier' as const },
      ]);
    const goal = target({ enforceBudget: false, locks });
    const upTo = { 'compute.small': 14, 'compute.medium': 7 };
    const app = Object.entries(upTo).flatMap(([tier, most]) =>
      Array.from({ length: most }, (_, i) => ({ tier, replicas: i + 1 })),
    );
    const db = ['sql.small', 'sql.medium', 'sql.large'].map((tier) => ({ tier, replicas: 0 }));
    const all = sizeAll({ doc }, goal, bundles, noPolicy, [
      { nodeId: 'app', choices: app },
      { nodeId: 'db', choices: db },
    ]);
    const fast = sizeAll({ doc }, goal, bundles, noPolicy);
    expect(all.status).toBe('OPTIMAL');
    expect(fast.best?.costMicroUsd).toBe(all.best?.costMicroUsd);
  });

  it('keeps locked sizes', () => {
    const doc = i1();
    const locks = [
      { nodeId: 'app', what: 'count' as const },
      { nodeId: 'app', what: 'tier' as const },
    ];
    const result = sizeAll({ doc }, target({ enforceBudget: false, locks }), bundles, noPolicy);
    expect(sizingDiff(doc, result.asBuilt.input.doc, bundles).map((c) => c.nodeId)).not.toContain(
      'app',
    );
  });

  it('never selects a cheaper count that breaks a mandatory requirement', () => {
    const doc = i1();
    doc.workload = { ...doc.workload, rps: 100 };
    const policy: PolicyContext = {
      ...noPolicy,
      source: 'confirmed',
      requirementRev: 1,
      capabilities: [{ id: 'availability.high', level: 'must', predicateId: 'high_availability' }],
    };
    const free = sizeAll({ doc }, target(), bundles, noPolicy).asBuilt.input.doc;
    const bound = sizeAll({ doc }, target(), bundles, policy).asBuilt.input.doc;
    expect(appOf(free)?.replicas).toBe(1);
    expect(appOf(bound)?.replicas).toBe(2);
  });

  it('reports a missing price instead of a minimum', () => {
    const prices = bundles.pricing.prices.filter((p) => !p.priceId.startsWith('chart.compute.'));
    const unpriced = { ...bundles, pricing: { ...bundles.pricing, prices } };
    const result = sizeAll({ doc: b1001() }, target(), unpriced, noPolicy, b1001Space);
    expect(result.status).toBe('UNPRICED');
    expect(result.best?.costMicroUsd).toBeNull();
    expect(result.priceIssues?.length).toBeGreaterThan(0);
  });
});

/** Work that `readers` take from one buffer; every message costs a worker what it costs in A§8.6 (500 a second). */
function buffered(
  variant: 'stream.kinesis' | 'queue.sqs',
  rps: number,
  readers: string[],
  peak?: ArchitectureDoc['workload']['peak'],
): ArchitectureDoc {
  const doc = i1();
  const like = (id: string, of: string, config: Record<string, unknown>) => {
    const found = bundles.catalog.variants.find((v) => v.id === of)!;
    return {
      id,
      type: found.family,
      variant: of,
      label: id,
      config,
      ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
    };
  };
  const link = (source: string, target: string, mode: 'sync' | 'async') => ({
    id: `${source}__${target}`,
    source,
    target,
    mode,
    carries: 'writes' as const,
  });
  return {
    ...doc,
    nodes: [
      like('web', 'client.web', {}),
      like('lb', 'loadBalancer.alb', {}),
      like('app', 'compute.fargate', { replicas: 40 }),
      like('buffer', variant, variant === 'queue.sqs' ? {} : { shards: 40 }),
      ...readers.flatMap((r) => [
        like(r, 'worker.fargate', { replicas: 1 }),
        like(`${r}-table`, 'nosql.dynamodb', {}),
      ]),
    ] as ArchitectureDoc['nodes'],
    edges: [
      link('web', 'lb', 'sync'),
      link('lb', 'app', 'sync'),
      link('app', 'buffer', 'async'),
      ...readers.flatMap((r) => [link('buffer', r, 'async'), link(r, `${r}-table`, 'sync')]),
    ],
    workload: { rps, readShare: 0, payloadKB: 1, asyncTargetSec: 300, ...(peak ? { peak } : {}) },
    constraints: { ...doc.constraints, monthlyBudgetUsd: 1e6, maxLatencyMs: 5000 },
    layout: {},
  };
}

describe('workers behind a buffer (A§8.6)', () => {
  const copies = (doc: ArchitectureDoc, id: string) =>
    doc.nodes.find((n) => n.id === id)?.config['replicas'];

  it('each reader of a stream gets the size that keeps up, also when all of them are too small', () => {
    const doc = buffered('stream.kinesis', 2000, ['bills', 'search']);
    const built = sizeAll({ doc }, target(), bundles, noPolicy).asBuilt.input.doc;
    // 2,000 a second: 5 workers take 2,375 for good, 4 only 1,900.
    expect([copies(built, 'bills'), copies(built, 'search')]).toEqual([5, 5]);
    expect(run(built).regimes.baseline.nodes['buffer']?.health).not.toBe('critical');
  });

  it('a batch gets the workers that finish it within its window', () => {
    const batch = { records: 40e6, windowSec: 10_800, runsPerMonth: 30 };
    const loaded = (variant: 'stream.kinesis' | 'queue.sqs', readers: string[]) => {
      const doc = buffered(variant, 120, readers);
      const like = doc.nodes.find((n) => n.id === 'web')!;
      const files = { ...like, id: 'files', type: 'source', variant: 'source.batch', config: {} };
      doc.nodes.push(files as ArchitectureDoc['nodes'][number]);
      const load = { source: 'files', target: 'buffer', mode: 'async', carries: 'writes' } as const;
      doc.edges.push({ id: 'files__buffer', ...load });
      return { ...doc, workload: { ...doc.workload, batch } };
    };
    // 3,703.7 records a second and 120 requests: 8 workers keep up with 3,800 for good, 9 with 4,275.
    const queue = sizeAll({ doc: loaded('queue.sqs', ['bills']) }, target(), bundles, noPolicy);
    const built = queue.asBuilt.input.doc;
    expect(copies(built, 'bills')).toBe(9);
    expect(run(built).regimes.baseline.nodes['buffer']?.health).not.toBe('critical');
    // A reader that takes a tenth of the stream needs a tenth of them.
    const stream = loaded('stream.kinesis', ['bills', 'audit']);
    stream.edges.find((e) => e.target === 'audit')!.share = { write: 0.1 };
    const both = sizeAll({ doc: stream }, target(), bundles, noPolicy).asBuilt.input.doc;
    expect([copies(both, 'bills'), copies(both, 'audit')]).toEqual([9, 1]);
  });

  it('one reader that needs a few does not make another one larger', () => {
    const doc = buffered('stream.kinesis', 2000, ['bills', 'audit']);
    doc.edges.find((e) => e.target === 'audit')!.share = { write: 0.1 };
    const built = sizeAll({ doc }, target(), bundles, noPolicy).asBuilt.input.doc;
    expect([copies(built, 'bills'), copies(built, 'audit')]).toEqual([5, 1]);
  });
});
