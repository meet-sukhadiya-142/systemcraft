import type {
  ArchitectureDoc,
  ComputedCandidate,
  ContinuationRecord,
  CoveredRange,
  PolicyContext,
  SearchSpace,
  SearchSummary,
} from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { certify, declareSpace, enumerate, nextSlice, type SearchClaim } from '../src/index.js';
import { b1001, bundles, i1, noPolicy } from './helpers.js';

const spaceFor = (
  doc: ArchitectureDoc,
  preset?: 'b10_01' | 'i1_ingress',
  policy = noPolicy,
): SearchSpace => ({
  scopeId: 'scp_aaaaaaaaaaaaaaaa',
  ...declareSpace({ doc }, preset ? { preset } : {}, bundles, policy),
});

/** Runs one slice, stopped after `stopAfter` checkpoints when given. */
function slice(
  doc: ArchitectureDoc,
  space: SearchSpace,
  resume?: ContinuationRecord,
  stopAfter?: number,
): { rows: ComputedCandidate[]; summary: SearchSummary } {
  const search = enumerate({ doc }, space, bundles, noPolicy, resume);
  const rows: ComputedCandidate[] = [];
  let checkpoints = 0;
  let next = search.next();
  while (!next.done) {
    if (next.value.kind === 'candidate') rows.push(next.value.candidate);
    else checkpoints += 1;
    next = search.next(checkpoints === stopAfter ? { stop: 'cancelled' } : undefined);
  }
  return { rows, summary: next.value };
}

function claimOf(summary: SearchSummary, rows: ComputedCandidate[]): SearchClaim {
  if (summary.status === 'INCOMPLETE') throw new Error('not finished');
  return {
    status: summary.status,
    covered: summary.certificate?.covered ?? [],
    rows,
    ...(summary.winner ? { winnerInputHash: summary.winner.inputHash } : {}),
  };
}

describe('SCN-13 G9', () => {
  const doc = b1001();
  const space = spaceFor(doc, 'b10_01');
  const { rows, summary } = slice(doc, space);
  const claim = claimOf(summary, rows);
  const check = (over: Partial<SearchClaim>) =>
    certify({ doc }, space, bundles, noPolicy, { ...claim, ...over });

  it('certifies S-B1001 and names the evidence of its one branch', () => {
    expect(check({})).toEqual({
      certified: true,
      branches: [{ branchId: 'b', evidence: 'evaluated', ref: 'b[0,4)' }],
      winner: {
        position: { branchId: 'b', index: 1 },
        inputHash: rows[1]?.inputHash,
        costMicroUsd: 216_240_000,
      },
    });
  });

  it('certifies an infeasible space and the default I1 space with its bounds', () => {
    const tight = b1001({ monthlyBudgetUsd: 200 });
    const tightSpace = spaceFor(tight, 'b10_01');
    const none = slice(tight, tightSpace);
    expect(
      certify({ doc: tight }, tightSpace, bundles, noPolicy, claimOf(none.summary, none.rows)),
    ).toMatchObject({ certified: true, winner: null });

    const large = i1();
    const largeSpace = spaceFor(large);
    const found = slice(large, largeSpace);
    const result = certify(
      { doc: large },
      largeSpace,
      bundles,
      noPolicy,
      claimOf(found.summary, found.rows),
    );
    if (!result.certified) throw new Error(result.reason);
    expect(result.winner?.costMicroUsd).toBe(found.summary.winner?.costMicroUsd);
    expect(result.branches.some((b) => b.evidence === 'bound')).toBe(true);
  });

  it('accepts two slices only together', () => {
    const first = slice(doc, space, undefined, 2);
    const record = first.summary.continuation;
    if (!record) throw new Error('not interrupted');
    const second = slice(doc, space, nextSlice(record, 256));
    const whole = claimOf(second.summary, [...first.rows, ...second.rows]);
    expect(whole.covered.map((c) => [c.slice, c.from, c.to])).toEqual([
      [1, 0, 2],
      [2, 2, 4],
    ]);
    expect(certify({ doc }, space, bundles, noPolicy, whole)).toMatchObject({
      certified: true,
      winner: { inputHash: summary.winner?.inputHash },
    });
    expect(check({ rows: second.rows })).toEqual({
      certified: false,
      reason: 'b[2] is better than the reported winner',
    });
  });

  it('a missing price on a design that fails anyway does not stop the proof', () => {
    // Only the large tasks lose their price, and one is over the latency target at every count.
    const slow = b1001({ maxLatencyMs: 20.05 });
    const slowSpace = spaceFor(slow, 'b10_01');
    const prices = {
      ...bundles,
      pricing: {
        ...bundles.pricing,
        prices: bundles.pricing.prices.filter((p) => p.priceId !== 'chart.compute.large'),
      },
    };
    const search = enumerate({ doc: slow }, slowSpace, prices, noPolicy);
    const found: ComputedCandidate[] = [];
    let next = search.next();
    for (; !next.done; next = search.next())
      if (next.value.kind === 'candidate') found.push(next.value.candidate);
    const priced = found.filter((r) => r.resultHash).map((r) => [r.reasonCode, r.costMicroUsd]);
    expect(priced).toContainEqual(['FAIL_LATENCY', undefined]);
    expect(
      certify({ doc: slow }, slowSpace, prices, noPolicy, claimOf(next.value, found)),
    ).toMatchObject({ certified: true, winner: null });
  });

  it('rules out designs a requirement forbids without evaluating them', () => {
    const several: PolicyContext = {
      ...noPolicy,
      capabilities: [{ id: 'availability.high', level: 'must', predicateId: 'high_availability' }],
    };
    const large = i1();
    const largeSpace = spaceFor(large, undefined, several);
    const search = enumerate({ doc: large }, largeSpace, bundles, several);
    const found: ComputedCandidate[] = [];
    let next = search.next();
    for (; !next.done; next = search.next())
      if (next.value.kind === 'candidate') found.push(next.value.candidate);
    const { status, counts } = next.value;
    expect(status).toBe('OPTIMAL');
    expect(counts.excluded).toBeGreaterThan(counts.evaluated);
    const forbidden = found.filter((r) => r.reasonCode === 'BLOCKED_REQUIREMENT');
    expect(forbidden.every((r) => r.resultHash === undefined)).toBe(true);
    const claim = claimOf(next.value, found);
    const check = (policy: PolicyContext) =>
      certify({ doc: large }, largeSpace, bundles, policy, claim);
    expect(check(several)).toMatchObject({ certified: true });
    // The same rows prove nothing under a policy that allows those designs.
    expect(check(noPolicy)).toMatchObject({ certified: false });
  });

  const range = (from: number, to: number, slice = 1): CoveredRange => ({
    branchId: 'b',
    from,
    to,
    slice,
  });
  const edited = (index: number, over: Partial<ComputedCandidate>): ComputedCandidate[] =>
    rows.map((r, i) => (i === index ? { ...r, ...over } : r));

  it.each<[string, Partial<SearchClaim>, string]>([
    ['a gap in the coverage', { covered: [range(0, 2), range(3, 4, 2)] }, 'b[2,3) is not covered'],
    ['an overlap', { covered: [range(0, 3), range(2, 4, 2)] }, 'b[2,3) is covered twice'],
    ['an uncovered end', { covered: [range(0, 3)] }, 'b[3,4) is not covered'],
    ['a missing row', { rows: rows.filter((_, i) => i !== 2) }, 'b[2,3) has no evidence'],
    ['two rows for one position', { rows: [...rows, ...rows.slice(3)] }, 'b[3] has two rows'],
    [
      'a dearer winner',
      { winnerInputHash: rows[2]?.inputHash ?? '' },
      'b[1] is better than the reported winner',
    ],
    ['a feasible design called infeasible', { status: 'INFEASIBLE' }, 'b[1] is feasible'],
    [
      'an unknown price',
      { rows: edited(3, { decision: 'unresolved', reasonCode: 'UNPRICED' }) },
      'b[3] has an unknown price',
    ],
    [
      'an altered cost',
      { rows: edited(1, { costMicroUsd: 1 }) },
      'b[1] does not replay to its stored cost',
    ],
    [
      'an altered result',
      { rows: edited(1, { resultHash: 'f'.repeat(64) }) },
      'b[1] does not replay to its stored result',
    ],
    [
      'an evaluated design called pruned',
      { rows: edited(0, { decision: 'pruned', reasonCode: 'BOUND_COST' }) },
      'b[0] is not ruled out by a bound',
    ],
  ])('refuses %s', (_, over, reason) => {
    expect(check(over)).toEqual({ certified: false, reason });
  });
});
