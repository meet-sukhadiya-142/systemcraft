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

  it('a burst surge adds a surge interval at the end of the month', () => {
    const result = evaluate(
      { doc: i1(), scenario: { kind: 'surge', multiplier: 3, mode: 'burst', durationSec: 600 } },
      bundles,
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.timeline.entry.at(-1)).toMatchObject({
      regime: 'surge',
      startSec: 2627400,
      endSec: 2628000,
      offeredRps: 3000,
    });
    expect(result.regimes.surge?.nodes['db']?.health).toBe('critical');
  });
});
