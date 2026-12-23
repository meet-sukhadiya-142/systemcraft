import type { ArchitectureDoc, ValidResult } from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5Json from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6Json from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { simulateQueue } from '../src/queue.js';
import { bundles, i1, node, run } from './helpers.js';

const sample = (json: unknown): ArchitectureDoc =>
  JSON.parse(JSON.stringify(json)) as ArchitectureDoc;

const metrics = (r: ValidResult, regime: string, id: string) => {
  const m = r.regimes[regime]?.nodes[id];
  if (!m) throw new Error(`no ${regime} metrics for ${id}`);
  return m;
};

const lines = (r: ValidResult, nodeId: string) =>
  r.cost.status === 'AVAILABLE' ? r.cost.lines.filter((l) => l.nodeId === nodeId) : [];

const quantity = (r: ValidResult, nodeId: string, item: RegExp) =>
  lines(r, nodeId).find((l) => item.test(l.item))?.quantity;

const errorCodes = (doc: ArchitectureDoc) => {
  const result = evaluate({ doc }, bundles);
  return result.valid ? [] : result.issues.filter((i) => i.severity === 'error').map((i) => i.code);
};

describe('queue fluid model (A§8.6, ENG-08)', () => {
  it('A§8.6 oracle: 100 → 300 msg/s for 60 s at μ 200 builds 6,000, ages 30 s and drains in 60 s', () => {
    const sim = simulateQueue(
      'q',
      200,
      [
        { startSec: 0, endSec: 600, regime: 'baseline' },
        { startSec: 600, endSec: 660, regime: 'peak' },
        { startSec: 660, endSec: 1800, regime: 'baseline' },
      ],
      new Map([
        ['baseline', 100],
        ['peak', 300],
      ]),
      undefined,
    );
    expect(sim.peakBacklog).toBe(6000);
    expect(sim.maxAgeSec).toBe(30);
    expect(sim.drainSec).toBe(60);
    expect(sim.endBacklog).toBe(0);
    const peak = sim.segments.find((s) => s.regime === 'peak');
    const recovery = sim.segments.find((s) => s.regime === 'recovery');
    expect(peak?.departures).toBe(12000);
    expect(recovery).toMatchObject({ startSec: 660, endSec: 720, departures: 12000 });
    // Conservation: everything that arrived has left.
    expect(sim.departures).toBe(100 * 600 + 300 * 60 + 100 * 1140);
  });

  it('an undrainable queue reports an unbounded drain time', () => {
    const sim = simulateQueue(
      'q',
      20,
      [{ startSec: 0, endSec: 100, regime: 'baseline' }],
      new Map([['baseline', 30]]),
      undefined,
    );
    expect(sim.peakBacklog).toBe(1000);
    expect(sim.drainSec).toBe('unbounded');
  });

  it('V6: a processing queue with no consumer warns W_NO_CONSUMER', () => {
    const doc = sample(b3Json);
    doc.edges = doc.edges.filter((e) => e.source !== 'notifyq');
    const result = evaluate({ doc }, bundles);
    expect(result.issues.some((i) => i.code === 'W_NO_CONSUMER' && i.nodeId === 'notifyq')).toBe(
      true,
    );
  });
});

describe('V10 autoscaling (A§8.7)', () => {
  it('rejects autoscaling on a component that scales on its own', () => {
    const doc = sample(b3Json);
    node(doc, 'stock').policies = { autoscaling: { min: 1, max: 4, target: 0.7 } };
    expect(errorCodes(doc)).toContain('E_CONFIG_RANGE');
  });

  it('rejects min above max', () => {
    const doc = i1();
    node(doc, 'app').policies = { autoscaling: { min: 5, max: 2, target: 0.7 } };
    expect(errorCodes(doc)).toContain('E_CONFIG_RANGE');
  });

  it('B.3 checkout scales to hold the 0.7 target at peak', () => {
    const r = run(sample(b3Json));
    expect(metrics(r, 'peak', 'checkout').effectiveReplicas).toBeGreaterThan(
      metrics(r, 'baseline', 'checkout').effectiveReplicas ?? 0,
    );
  });
});

describe('Appendix B samples', () => {
  it('B.3: the gateway throttle binds at 11,180 RPS against 10,000', () => {
    const r = run(sample(b3Json));
    const gw = metrics(r, 'peak', 'gw');
    expect(gw.utilisation['throttle']).toBeCloseTo(1.118, 6);
    expect(gw.health).toBe('critical');
  });

  it('B.3: the hot SKU partition is 3.6 Critical and fails the peak throughput check', () => {
    const r = run(sample(b3Json));
    expect(metrics(r, 'peak', 'stock').utilisation['hotPartitionWrites']).toBeCloseTo(3.6, 9);
    const check = r.verdict.checks.find((c) => c.check === 'throughput' && c.regime === 'peak');
    expect(check).toMatchObject({ status: 'FAIL', limiting: { nodeId: 'stock' } });
  });

  it('B.3: the order queue absorbs the burst at μ = 4,750 (payment limit × 0.95) within its age target', () => {
    const r = run(sample(b3Json));
    const q = r.regimes['peak']?.queues['orderq'];
    expect(q?.drainRateMps).toBeCloseTo(4750, 9);
    expect(q?.peakBacklog).toBeGreaterThan(0);
    expect(typeof q?.maxAgeSec === 'number' && q.maxAgeSec < 300).toBe(true);
    expect(r.timeline.queues['orderq']?.some((s) => s.regime === 'recovery')).toBe(true);
  });

  it('B.4: the hotel queue never drains (20/s provider limit below 30/s arrivals)', () => {
    const r = run(sample(b4Json));
    expect(r.regimes['baseline']?.queues['hotelq']?.steadyUtilisation).toBeGreaterThan(1);
    expect(r.regimes['peak']?.queues['hotelq']?.drainSec).toBe('unbounded');
    expect(r.verdict.overall).toBe('INFEASIBLE');
  });

  it('B.5: nightly files count 20,000 a run and 600,000 a month', () => {
    const r = run(sample(b5Json));
    expect(quantity(r, 'landing', /PUT/)).toBeCloseTo(600, 6);
    expect(quantity(r, 'landing', /GET/)).toBeCloseTo(600, 6);
    expect(quantity(r, 'etl', /DPU/)).toBeCloseTo(1666.6667, 3);
    expect(quantity(r, 'dw', /RPU/)).toBeCloseTo(333.3333, 3);
  });

  it('B.5: six Kinesis shards saturate at the 25,000 RPS peak', () => {
    const r = run(sample(b5Json));
    expect(metrics(r, 'peak', 'stream').utilisation['shardRecords']).toBeCloseTo(25000 / 6000, 9);
    expect(metrics(r, 'peak', 'enrich').utilisation['concurrency']).toBeCloseTo(0.95, 9);
  });

  it('B.6: usage stream drains steadily with every app write fanned out to it', () => {
    const r = run(sample(b6Json));
    expect(r.regimes['baseline']?.queues['usage']?.steadyUtilisation).toBeLessThan(0.95);
    const throughput = r.verdict.checks.filter((c) => c.check === 'throughput');
    expect(throughput.every((c) => c.status === 'PASS')).toBe(true);
  });

  it('every sample evaluates deterministically with every cost line sourced', () => {
    for (const json of [b3Json, b4Json, b5Json, b6Json]) {
      const a = run(sample(json));
      const b = run(sample(json));
      expect(b.resultHash).toBe(a.resultHash);
      expect(a.cost.status).toBe('AVAILABLE');
      if (a.cost.status !== 'AVAILABLE') continue;
      for (const line of a.cost.lines) {
        expect(line.microUsd).toBeGreaterThanOrEqual(0);
        expect(line.priceRefs.length).toBeGreaterThan(0);
      }
      const byNode = Object.values(a.cost.byNode).reduce((s, v) => s + v, 0);
      expect(byNode + a.cost.sharedMicroUsd).toBe(a.cost.totalMicroUsd);
    }
  });
});
