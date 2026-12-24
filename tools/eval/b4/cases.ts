import type { SearchCase } from '../b10/designs.js';

// B4 (guide 18 §2.5): six spaces the oracle proves empty, and two controls that T-14 never counts.

const pool = (id: string, tiers: string[], counts: number[]) => ({ id, tiers, counts });
const b1001 = {
  rps: 1000,
  readShare: 0,
  latencyMs: 25,
  budgetUsd: 300,
  pools: [pool('app', ['compute.medium', 'compute.large'], [2, 3])],
  switches: [],
} satisfies Partial<SearchCase>;

export const B10_01: SearchCase = { ...b1001, id: 'B10-01', title: 'Two task sizes × two counts' };

export const B4_CASES: readonly SearchCase[] = [
  {
    id: 'B4-1',
    title: 'Writes above the largest database size in S',
    rps: 3000,
    readShare: 0,
    latencyMs: 500,
    budgetUsd: 100_000,
    pools: [pool('app', ['compute.large'], [4, 5])],
    store: { tiers: ['sql.small', 'sql.medium', 'sql.large'] },
    switches: ['cache'],
  },
  { ...b1001, id: 'B4-2', title: 'Latency target below the only path', latencyMs: 19 },
  { ...b1001, id: 'B4-3', title: 'B10-01 on a $200 budget', budgetUsd: 200 },
  {
    id: 'B4-4',
    title: 'Two functions share the account concurrency',
    rps: 1200,
    readShare: 0.5,
    latencyMs: 5000,
    budgetUsd: 100_000,
    pools: [pool('api', [], []), pool('rules', [], [])],
    functionMs: 450,
    store: { tiers: ['sql.medium', 'sql.large'] },
    switches: [],
  },
  { ...b1001, id: 'B4-5', title: 'A budget of zero', budgetUsd: 0 },
  {
    ...b1001,
    id: 'B4-6',
    title: 'An unpriced size that is too small in any case',
    budgetUsd: 200,
    pools: [pool('app', ['compute.small', 'compute.medium'], [2, 3])],
    unpriced: ['chart.compute.small'],
  },
];

export const B4_CONTROLS: readonly SearchCase[] = [
  {
    ...b1001,
    id: 'C-UNPRICED',
    title: 'An unpriced size that could still fit',
    unpriced: ['chart.compute.large'],
  },
  {
    ...b1001,
    id: 'C-TIE',
    title: 'Two designs with the same cost, latency and headroom',
    latencyMs: 45,
    budgetUsd: 1000,
    pools: [pool('a', ['compute.medium'], [3, 4]), pool('b', ['compute.medium'], [3, 4])],
  },
];
