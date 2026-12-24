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
