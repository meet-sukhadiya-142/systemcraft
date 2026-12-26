import {
  type ArchitectureDoc,
  type CandidateEvent,
  type ContinuationRecord,
  type DeclaredSpace,
  type EnumerateControl,
  type PolicyContext,
  type SearchSpace,
  searchSummarySchema,
  type SearchSummary,
  type SpaceRequest,
} from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b6Json from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { describe, expect, it } from 'vitest';
import {
  certify,
  cheaperDesign,
  declareSpace,
  enumerate,
  inputAt,
  nextSlice,
  positionsPerBranch,
  startRecord,
  totalPositions,
} from '../src/index.js';
import { b1001, bundles, copy, i1, noPolicy, run } from './helpers.js';

const scope = (declared: DeclaredSpace, maxEvaluations = 100_000): SearchSpace => ({
  scopeId: 'scp_aaaaaaaaaaaaaaaa',
  ...declared,
  limits: { ...declared.limits, maxEvaluations },
});
const declare = (
  doc: ArchitectureDoc,
  request: SpaceRequest = {},
  policy: PolicyContext = noPolicy,
  maxEvaluations?: number,
): SearchSpace => scope(declareSpace({ doc }, request, bundles, policy), maxEvaluations);

type Row = Omit<CandidateEvent, 'candidateId'>;
interface Played {
  rows: Row[];
  records: ContinuationRecord[];
  summary: SearchSummary;
}
/** Runs a search to its end, or stops it with the control `stopAfter` returns for a checkpoint. */
function play(
  doc: ArchitectureDoc,
  space: SearchSpace,
  over: {
    policy?: PolicyContext;
    resume?: ContinuationRecord;
    stopAfter?: number;
    prices?: typeof bundles;
  } = {},
): Played {
  const search = enumerate(
    { doc },
    space,
    over.prices ?? bundles,
    over.policy ?? noPolicy,
    over.resume,
  );
  const rows: Row[] = [];
  const records: ContinuationRecord[] = [];
  let control: EnumerateControl | undefined;
  for (;;) {
    const next = search.next(control);
    if (next.done) {
      expect(searchSummarySchema.safeParse(next.value).error).toBeUndefined();
      return { rows, records, summary: next.value };
    }
    if (next.value.kind === 'candidate') rows.push(next.value.candidate);
    else records.push(next.value.continuation);
    control = records.length === over.stopAfter ? { stop: 'cancelled' } : undefined;
  }
}

const usagePlans: PolicyContext = {
  ...noPolicy,
  capabilities: [{ id: 'tenancy.rate_limiting', level: 'must', predicateId: 'tenant_rate_limits' }],
};

describe('SCN-07 the documented spaces', () => {
  it('S-B1001 finds three medium tasks at $216.24', () => {
    const doc = b1001();
    const space = declare(doc, { preset: 'b10_01' });
    const { rows, summary } = play(doc, space);
    expect(rows.map((r) => [r.position?.index, r.reasonCode, r.costMicroUsd])).toEqual([
      [0, 'FAIL_THROUGHPUT', 144_160_000],
      [1, 'FEASIBLE_BEST', 216_240_000],
      [2, 'FEASIBLE_NOT_BEST', 288_320_000],
      [3, 'FAIL_BUDGET', 432_480_000],
    ]);
    expect(summary).toMatchObject({
      status: 'OPTIMAL',
      winner: { costMicroUsd: 216_240_000, inputHash: rows[1]?.inputHash },
      counts: { evaluated: 4, unexplored: 0 },
    });
  });

  it('S-B1001 at $200 is infeasible and names the charge that exceeds the budget', () => {
    const doc = b1001({ monthlyBudgetUsd: 200 });
    const { summary } = play(doc, declare(doc, { preset: 'b10_01' }));
    expect(summary.status).toBe('INFEASIBLE');
    expect(summary.limiting).toMatchObject([
      {
        check: 'budget',
        actual: 216_240_000,
        target: 200_000_000,
        limiting: { nodeId: 'app' },
      },
    ]);
  });

  it('i1_ingress goes from $3,341.34 to the ALB-only $946.14', () => {
    const doc = i1();
    const space = declare(doc, { preset: 'i1_ingress' });
    const { rows, summary } = play(doc, space);
    expect(rows.map((r) => [r.position?.branchId, r.reasonCode, r.costMicroUsd])).toEqual([
      ['b0', 'FAIL_BUDGET', 3_341_340_879],
      ['b1', 'FEASIBLE_BEST', 946_140_879],
    ]);
    expect(summary).toMatchObject({ status: 'OPTIMAL', winner: { costMicroUsd: 946_140_879 } });
    const winner = inputAt({ doc }, space, { branchId: 'b1', index: 0 }, noPolicy, bundles);
    const result = run(winner!.doc);
    expect(result.regimes.baseline.latency.e2eMs).toBeCloseTo(35.45, 2);
    expect(result.regimes.baseline.nodes['db']?.rho).toBeCloseTo(0.8, 9);
    expect(cheaperDesign(run(doc), summary)).toEqual({
      status: 'OPTIMAL',
      alternative: summary.winner,
      gapMicroUsd: 2_395_200_000,
    });
  });

  it('a usage-plans MUST or a lock keeps the gateway, and the budget is then the limit', () => {
    const planned = i1();
    planned.nodes.find((n) => n.id === 'gw')!.config['usagePlans'] = true;
    const locked: SpaceRequest = {
      preset: 'i1_ingress',
      locks: [{ nodeId: 'gw', what: 'variant' }],
    };
    for (const [request, policy, design] of [
      [{ preset: 'i1_ingress' }, usagePlans, planned],
      [locked, noPolicy, i1()],
    ] as const) {
      const { rows, summary } = play(design, declare(design, request, policy), { policy });
      expect(rows.find((r) => r.position?.branchId === 'b1')).toMatchObject({
        decision: 'rejected',
        reasonCode: 'BLOCKED_REQUIREMENT',
        evidence: { ruleId: expect.any(String) },
      });
      expect(summary.status).toBe('INFEASIBLE');
      expect(summary.limiting).toMatchObject([
        { check: 'budget', actual: 3_341_340_879, limiting: { nodeId: 'gw' } },
      ]);
      expect(summary.winner).toBeUndefined();
    }
  });
});

describe('SCN-07 stop, retry and continue', () => {
  const doc = b1001();
  const whole = play(doc, declare(doc, { preset: 'b10_01' }));

  it('stops at the work cap and settles the other half in slice 2', () => {
    const space = declare(doc, { preset: 'b10_01' }, noPolicy, 2);
    const first = play(doc, space);
    expect(first.summary).toMatchObject({
      status: 'INCOMPLETE',
      stopReason: 'work_cap',
      continuation: { cursor: { branchId: 'b', index: 2 }, remaining: { evaluations: 0 } },
    });
    expect(first.summary.certificate).toBeUndefined();
    const stored = JSON.parse(JSON.stringify(first.summary.continuation)) as ContinuationRecord;
    const second = play(doc, space, { resume: nextSlice(stored, 2) });
    expect(second.rows.map((r) => r.position?.index)).toEqual([2, 3]);
    expect(second.summary).toMatchObject({
      status: 'OPTIMAL',
      winner: whole.summary.winner,
      counts: whole.summary.counts,
      certificate: {
        covered: [
          { branchId: 'b', from: 0, to: 2, slice: 1 },
          { branchId: 'b', from: 2, to: 4, slice: 2 },
        ],
      },
    });
  });

  it('a stop after one size leaves the cursor at 1, and a retry never repeats work', () => {
    const space = declare(doc, { preset: 'b10_01' }, noPolicy, 4);
    const stopped = play(doc, space, { stopAfter: 1 });
    expect(stopped.summary).toMatchObject({
      status: 'INCOMPLETE',
      stopReason: 'cancelled',
      continuation: {
        cursor: { branchId: 'b', index: 1 },
        slice: 1,
        remaining: { evaluations: 3 },
      },
    });
    const retried = play(doc, space, { resume: stopped.summary.continuation! });
    expect(stopped.rows.length + retried.rows.length).toBe(whole.rows.length);
    expect(retried.summary.certificate?.covered).toEqual([
      { branchId: 'b', from: 0, to: 4, slice: 1 },
    ]);
    expect(retried.summary.winner).toEqual(whole.summary.winner);
  });

  it('gives the same answer wherever a larger search is interrupted', () => {
    const design = i1();
    design.constraints.monthlyBudgetUsd = 600;
    const space = declare(design, { sites: ['gw', 'app', 'db'] });
    const full = play(design, space);
    expect(full.summary.status).toBe('INFEASIBLE');
    for (const stopAfter of [1, 7, Math.floor(full.records.length / 2)]) {
      const { summary } = play(design, space, { stopAfter });
      const rest = play(design, space, { resume: nextSlice(summary.continuation!, 1000) });
      expect(rest.summary.limiting).toEqual(full.summary.limiting);
      expect(rest.summary.counts).toEqual(full.summary.counts);
    }
  });
});

describe('SCN-07 the default space', () => {
  it('declares changes, sizes and everything it leaves out', () => {
    const { switches, sizing, omitted } = declare(i1());
    expect(switches.map((s) => s.switchId)).toEqual([
      'apigw_to_alb:gw',
      'swap:app',
      'swap:db',
      'make_async_via_queue:app__db',
    ]);
    expect(sizing.map((s) => s.nodeId)).toEqual(['lb', 'app', 'cache', 'db']);
    expect(sizing.find((s) => s.nodeId === 'app')?.choices).toContainEqual({
      tier: 'compute.medium',
      replicas: 4,
    });
    expect(omitted).toContainEqual({ site: 'client', reason: expect.stringMatching(/^add_cdn/) });

    const few = declare(i1(), { sites: ['db'], locks: [{ nodeId: 'db', what: 'variant' }] });
    expect(few.switches).toEqual([]);
    expect(few.sizing.map((s) => s.nodeId)).toEqual(['db']);
    expect(few.omitted).toContainEqual({ site: 'db', reason: 'swap: db is locked' });
    expect(few.omitted).toContainEqual({
      site: 'gw',
      reason: 'apigw_to_alb: the site was not requested',
    });
  });

  it('never moves more than eight switches or lists more than 4,096 sizes a branch', () => {
    const doc = i1();
    const app = doc.nodes.find((n) => n.id === 'app')!;
    for (let i = 0; i < 9; i += 1) {
      doc.nodes.push({ ...app, id: `svc${i}` });
      doc.edges.push({
        ...doc.edges.find((e) => e.id === 'lb__app')!,
        id: `lb__svc${i}`,
        target: `svc${i}`,
      });
    }
    const space = declare(doc);
    expect(space.switches).toHaveLength(8);
    expect(positionsPerBranch(space)).toBeLessThanOrEqual(4096);
    expect(space.omitted.some((o) => /at most 8 changes/.test(o.reason))).toBe(true);
    expect(space.omitted.some((o) => /too many combinations/.test(o.reason))).toBe(true);
  });

  it('puts every position in one row, and the counts add up', () => {
    const doc = i1();
    const space = declare(doc);
    const { rows, summary } = play(doc, space, {});
    const { counts, certificate } = summary;
    const { unexplored, ...settled } = counts;
    expect(unexplored).toBe(0);
    expect(Object.values(settled).reduce((a, b) => a + b)).toBe(totalPositions(space));
    expect(certificate?.covered).toEqual(
      expect.arrayContaining(
        certificate!.branches.map(({ branchId }) => ({
          branchId,
          from: 0,
          to: positionsPerBranch(space),
          slice: 1,
        })),
      ),
    );
    expect(rows.every((r) => r.position !== undefined)).toBe(true);
  });

  // Every bound is checked against the engine, for the three kinds of topology and with a peak regime.
  it.each([
    ['at 1×', {}, {}],
    [
      'at 3× under the healthy limit',
      { rps: 3000 },
      { feasibilityMode: 'healthy_only', monthlyBudgetUsd: 2500 },
    ],
    [
      'with a peak',
      { peak: { multiplier: 3, durationSec: 3600, perMonth: 30 } },
      { maxLatencyMs: 60 },
    ],
  ] as const)(
    'finds what trying every design finds, %s',
    (_, workload, constraints) => {
      const doc = i1();
      Object.assign(doc.workload, workload);
      Object.assign(doc.constraints, constraints);
      const space = declare(doc, { sites: ['gw', 'app', 'db', 'app__db'] });
      const { rows, summary } = play(doc, space);
      const costs: number[] = [];
      const size = positionsPerBranch(space);
      for (const { branchId } of summary.certificate?.branches ?? [])
        for (let index = 0; index < size; index += 1) {
          const input = inputAt({ doc }, space, { branchId, index }, noPolicy, bundles);
          const result = input && evaluate(input, bundles);
          if (!result?.valid || result.verdict.overall !== 'FEASIBLE') continue;
          if (result.cost.status !== 'AVAILABLE') throw new Error('unpriced');
          costs.push(result.cost.totalMicroUsd);
        }
      expect(costs.length).toBeGreaterThan(0);
      expect(summary.winner?.costMicroUsd).toBe(Math.min(...costs));
      expect(rows.some((r) => r.decision === 'pruned')).toBe(true);
      // A pruned row states a bound that its own first design respects.
      for (const row of rows.filter((r) => r.reasonCode === 'BOUND_COST').slice(0, 50)) {
        const input = inputAt({ doc }, space, row.position!, noPolicy, bundles);
        const result = run(input!.doc);
        const claimed = Number(/≥ (\d+)/.exec(row.evidence?.bound ?? '')?.[1]);
        if (result.cost.status !== 'AVAILABLE') throw new Error('unpriced');
        expect(claimed).toBeLessThanOrEqual(result.cost.totalMicroUsd);
      }
    },
    60_000,
  );
});

/** The cheapest feasible design by the engine alone, at every position. */
function everyDesign(doc: ArchitectureDoc, space: SearchSpace): { best: number; feasible: number } {
  let best = Infinity;
  let feasible = 0;
  for (let n = 0; n < 2 ** space.switches.length; n += 1) {
    const branchId = `b${n.toString(2).padStart(space.switches.length, '0')}`;
    for (let index = 0; index < positionsPerBranch(space); index += 1) {
      const input = inputAt({ doc }, space, { branchId, index }, noPolicy, bundles);
      const result = input && evaluate(input, bundles);
      if (!result?.valid || result.verdict.overall !== 'FEASIBLE') continue;
      if (result.cost.status !== 'AVAILABLE') throw new Error('unpriced');
      feasible += 1;
      best = Math.min(best, result.cost.totalMicroUsd);
    }
  }
  return { best, feasible };
}

describe('SCN-07 sizes that change the traffic or the load of another node', () => {
  const rich = (json: unknown): ArchitectureDoc => {
    const doc = copy<ArchitectureDoc>(json);
    doc.constraints.monthlyBudgetUsd = 90_000;
    return doc;
  };
  const connections = (): ArchitectureDoc => {
    const doc = i1();
    doc.nodes.find((n) => n.id === 'db')!.config['poolSizePerClient'] = 100;
    return doc;
  };
  const workingSet = (): ArchitectureDoc => {
    const doc = i1();
    doc.nodes.find((n) => n.id === 'cache')!.config['workingSetGB'] = 8;
    return doc;
  };

  it.each([
    ['database connections that follow the callers', connections(), ['gw', 'app', 'db']],
    ['a cache whose hit ratio follows its size', workingSet(), ['gw', 'app', 'cache', 'db']],
    ['a worker behind a queue', rich(b6Json), ['app', 'tenantdb', 'hookw']],
    ['an autoscaled service', rich(b3Json), ['checkout', 'orderw', 'pcache']],
  ] as const)(
    'finds what trying every design finds with %s',
    (_, doc, sites) => {
      const space = declare(doc, { sites: [...sites] });
      const { rows, summary } = play(doc, space);
      const { best, feasible } = everyDesign(doc, space);
      expect(summary.status).toBe(feasible > 0 ? 'OPTIMAL' : 'INFEASIBLE');
      expect(summary.winner?.costMicroUsd ?? Infinity).toBe(best);
      expect(summary.counts.boundPruned).toBeGreaterThan(0);
      expect(
        certify({ doc }, space, bundles, noPolicy, {
          status: feasible > 0 ? 'OPTIMAL' : 'INFEASIBLE',
          covered: summary.certificate!.covered,
          rows,
          ...(summary.winner ? { winnerInputHash: summary.winner.inputHash } : {}),
        }),
      ).toMatchObject({ certified: true });
    },
    60_000,
  );

  it.each([
    ['B.3', copy<ArchitectureDoc>(b3Json)],
    ['B.4', copy<ArchitectureDoc>(b4Json)],
    ['B.6', copy<ArchitectureDoc>(b6Json)],
    ['B.6 with room in its budget', rich(b6Json)],
  ] as const)(
    'finishes %s, which has workers and queues, within one allowance',
    (_, doc) => {
      const space = declare(doc, {}, noPolicy, 256);
      expect(play(doc, space).summary).toMatchObject({
        status: expect.stringMatching(/^(OPTIMAL|INFEASIBLE)$/),
        counts: { unexplored: 0 },
      });
    },
    60_000,
  );
});

describe('SCN-07 missing prices', () => {
  it('leaves a possible design unresolved and never calls the search complete', () => {
    const prices = {
      ...bundles,
      pricing: {
        ...bundles.pricing,
        prices: bundles.pricing.prices.filter((p) => p.priceId !== 'chart.compute.large'),
      },
    };
    const doc = b1001();
    const space = scope(declareSpace({ doc }, { preset: 'b10_01' }, prices, noPolicy));
    const { rows, summary } = play(doc, space, { prices });
    expect(rows.map((r) => r.reasonCode)).toEqual([
      'FAIL_THROUGHPUT',
      'FEASIBLE_BEST',
      'UNPRICED',
      'UNPRICED',
    ]);
    expect(summary).toMatchObject({ status: 'INCOMPLETE', stopReason: 'unpriced' });
    expect(summary.continuation?.unresolved).toHaveLength(2);
  });
});

describe('SCN-07 the starting record', () => {
  it('names the versions it is given and covers nothing', () => {
    const doc = b1001();
    const versions = {
      engine: 'e',
      catalog: 'c',
      pricingSnapshot: 'p',
      assumptions: 'a',
      knowledge: 'k',
    };
    const space = declare(doc, { preset: 'b10_01' });
    expect(startRecord({ doc }, space, bundles, noPolicy, versions)).toMatchObject({
      versions,
      covered: [],
      counts: { unexplored: 4 },
      frontier: [{ branchId: 'b' }],
    });
  });
});
