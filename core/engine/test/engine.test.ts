import type { Bundles } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { classify, erlangC, expectedAttempts } from '../src/numeric.js';
import { canonicalise, evaluate, inputHashOf } from '../src/index.js';
import { bundles, i1, node, run } from './helpers.js';

describe('numeric kernels', () => {
  it('Erlang C matches the A§8.8 check value (c 4, S 20 ms, λ 150/s)', () => {
    const r = erlangC(4, 150, 20);
    expect(r.c).toBeCloseTo(0.5094, 4);
    expect(r.waitMs).toBeCloseTo(10.19, 2);
    expect(erlangC(4, 0, 20).waitMs).toBe(0);
    expect(erlangC(1, 100, 10).waitMs).toBe(Number.POSITIVE_INFINITY);
  });

  it('classifies health at the exact boundaries', () => {
    const at = (v: number) => classify({ num: v * 100000, den: 100000 });
    expect([at(0.69999), at(0.7), at(0.95), at(0.95001)]).toEqual([
      'healthy',
      'warning',
      'warning',
      'critical',
    ]);
  });

  it('expected attempts follow 1 + p + p² …', () => {
    expect(expectedAttempts(0.1, 2)).toBeCloseTo(1.11, 12);
    expect(expectedAttempts(0, 5)).toBe(1);
  });
});

describe('hashing and determinism', () => {
  const base = run(i1());

  it('ignores labels, names, layout and node/edge order', () => {
    const doc = i1();
    doc.name = 'Renamed';
    node(doc, 'db').label = 'Primary database';
    doc.layout = {};
    doc.nodes.reverse();
    doc.edges.reverse();
    const again = run(doc);
    expect(again.inputHash).toBe(base.inputHash);
    expect(again.resultHash).toBe(base.resultHash);
  });

  it('changes when a modelled field changes', () => {
    const doc = i1();
    node(doc, 'db').tier = 'sql.medium';
    expect(run(doc).inputHash).not.toBe(base.inputHash);
  });

  it('treats an explicit default config value like the default', () => {
    const doc = i1();
    node(doc, 'app').config['ioOverheadMs'] = 0;
    node(doc, 'db').config['readReplicas'] = 0;
    expect(inputHashOf(canonicalise(doc, undefined, bundles), bundles)).toBe(base.inputHash);
    expect(run(doc).resultHash).toBe(base.resultHash);
  });
});

describe('routing', () => {
  const twoApps = (routing?: 'fanout') => {
    const doc = i1();
    doc.nodes.push({ ...node(doc, 'app'), id: 'app2', label: 'App 2' });
    doc.edges.push(
      { id: 'lb__app2', source: 'lb', target: 'app2', mode: 'sync', carries: 'both' },
      { id: 'app2__db', source: 'app2', target: 'db', mode: 'sync', carries: 'both' },
    );
    if (routing)
      for (const e of doc.edges)
        if (e.source === 'lb') e.routing = { read: routing, write: routing };
    return run(doc).regimes.baseline;
  };

  it('splits by weight by default and copies the full flow on fan-out', () => {
    const split = twoApps();
    expect(split.nodes['app']?.offered.readRps).toBeCloseTo(400, 9);
    expect(split.nodes['app2']?.offered.readRps).toBeCloseTo(400, 9);
    const fanout = twoApps('fanout');
    expect(fanout.nodes['app']?.offered.readRps).toBeCloseTo(800, 9);
    expect(fanout.nodes['app2']?.offered.readRps).toBeCloseTo(800, 9);
  });
});

describe('prices', () => {
  it('reports cost UNAVAILABLE (never $0) when a price is missing', () => {
    const pricing = {
      ...bundles.pricing,
      prices: bundles.pricing.prices.filter((p) => p.priceId !== 'chart.cache.medium'),
    };
    const result = run(i1(), { ...bundles, pricing } as Bundles);
    expect(result.cost).toMatchObject({
      status: 'UNAVAILABLE',
      reason: { code: 'E_PRICE_MISSING', item: 'chart.cache.medium', nodeId: 'cache' },
    });
    expect(result.verdict.overall).toBe('UNAVAILABLE');
    expect(result.verdict.checks.find((c) => c.check === 'budget')?.status).toBe('UNAVAILABLE');
  });
});

describe('edge cases', () => {
  it('evaluates zero traffic without NaN or infinities', () => {
    const doc = i1();
    doc.workload.rps = 0;
    const result = evaluate({ doc }, bundles);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.regimes.baseline.nodes['db']?.health).toBe('idle');
    expect(result.ceilings.breaksAtRps).toBe(1187.5);
  });

  it('a burst surge replaces the traffic from month start at k × the baseline when there is no peak', () => {
    const result = evaluate(
      { doc: i1(), scenario: { kind: 'surge', multiplier: 3, mode: 'burst', durationSec: 600 } },
      bundles,
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.timeline.entry[0]).toMatchObject({
      regime: 'surge',
      startSec: 0,
      endSec: 600,
      offeredRps: 3000,
    });
    expect(result.timeline.entry[1]).toMatchObject({ regime: 'baseline', startSec: 600 });
    expect(result.regimes.surge?.nodes['db']?.health).toBe('critical');
  });

  it('a burst surge starts at the first peak at k × the peak rate for the peak duration (A§10)', () => {
    const doc = i1();
    doc.workload.rps = 100;
    doc.workload.peak = { multiplier: 2, durationSec: 1800, perMonth: 2 };
    const result = evaluate(
      { doc, scenario: { kind: 'surge', multiplier: 5, mode: 'burst' } },
      bundles,
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    const entry = result.timeline.entry;
    expect(entry[0]).toMatchObject({
      regime: 'surge',
      startSec: 0,
      endSec: 1800,
      offeredRps: 1000,
    });
    expect(entry[1]).toMatchObject({ regime: 'baseline', startSec: 1800, offeredRps: 100 });
    // The second peak is untouched and no second is counted twice.
    expect(entry.filter((i) => i.regime === 'peak')).toHaveLength(1);
    const total = entry.reduce((sum, i) => sum + (i.endSec - i.startSec), 0);
    expect(total).toBe(2628000);
  });
});

describe('relational readers (A§5.15, A§8.7)', () => {
  it('a read replica pays for its own copy of the storage, except on Aurora, which shares one', () => {
    const lines = (variant: string, readReplicas: number, tier?: string) => {
      const doc = i1();
      const db = node(doc, 'db');
      db.variant = variant;
      if (tier) db.tier = tier;
      db.config = { ...db.config, storageGB: 100, readReplicas };
      const result = run(doc);
      if (result.cost.status !== 'AVAILABLE') throw new Error('not priced');
      return result.cost.lines.filter((l) => l.nodeId === 'db');
    };
    for (const variant of ['rdbms.postgres', 'rdbms.mysql']) {
      const two = lines(variant, 2).find((l) => l.item === 'Read replica storage');
      // Two replicas × 100 GB at the chart's $0.12 a GB.
      expect(two).toMatchObject({ quantity: 200, microUsd: 24_000_000 });
      expect(lines(variant, 0).some((l) => l.item === 'Read replica storage')).toBe(false);
    }
    expect(
      lines('rdbms.aurora', 2, 'aurora.r6g.large').some((l) => l.item === 'Read replica storage'),
    ).toBe(false);
  });

  it('a read replica is an sql.replica (2 vCPU, 5 ms) whatever the primary tier', () => {
    const doc = i1();
    const db = node(doc, 'db');
    db.tier = 'sql.large';
    db.config['deployment'] = 'singleAz';
    db.config['readReplicas'] = 1;
    const m = run(doc).regimes.baseline.nodes['db'];
    // 200 reads on one replica plus 0.25 × 200 replayed writes at 1,500 ops/s.
    expect(m?.utilisation['replica']).toBeCloseTo(250 / 1500, 12);
    const expected = 5 + erlangC(2, 250, 4 / 3).waitMs;
    expect(m?.latencyMs.read).toBeCloseTo(expected, 9);
  });

  it('a readable Multi-AZ cluster standby has the primary class, capacity and latency', () => {
    const doc = i1();
    const db = node(doc, 'db');
    db.tier = 'sql.large';
    db.config['deployment'] = 'multiAzCluster';
    const m = run(doc).regimes.baseline.nodes['db'];
    // Two standbys at 3,000 ops/s: (200 ÷ 2) ÷ 3,000 + 0.25 × 200 ÷ 3,000.
    expect(m?.utilisation['replica']).toBeCloseTo(150 / 3000, 12);
    expect(m?.capacity['replica']).toBe(6000);
    const expected = 11 / 3 + 4 / 3 + erlangC(4, 150, 4 / 3).waitMs;
    expect(m?.latencyMs.read).toBeCloseTo(expected, 9);
  });
});
