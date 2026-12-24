import { describe, expect, it } from 'vitest';
import { bruteForce } from '../b10/bruteforce.js';
import { bundlesFor, design, type SearchCase, withSizes } from '../b10/designs.js';
import { FILES, type OracleEntry, readOracle } from '../b10/generate.js';
import { evaluate } from '@systemcraft/engine';
import { B10_01, B4_CASES, B4_CONTROLS } from '../b4/cases.js';

const b4 = (id: string): SearchCase =>
  [...B4_CASES, ...B4_CONTROLS].find((c) => c.id === id) ?? B10_01;

describe('the B4 and B10 oracle', () => {
  it.each(Object.keys(FILES) as (keyof typeof FILES)[])(
    '%s is fresh',
    (name) => {
      expect(JSON.parse(JSON.stringify(FILES[name]()))).toEqual(readOracle(name));
    },
    120_000,
  );

  // The four rows of the table in ARCHITECTURE §9.8.1, worked by hand from the chart prices.
  it.each([
    ['compute.medium', 2, 144_160_000, 'INFEASIBLE', null],
    ['compute.medium', 3, 216_240_000, 'FEASIBLE', 23.2],
    ['compute.large', 2, 288_320_000, 'FEASIBLE', 20.35],
    ['compute.large', 3, 432_480_000, 'INFEASIBLE', 20.08],
  ])('B10-01 with %s × %i', (tier, replicas, cost, verdict, latency) => {
    const doc = withSizes(design(B10_01, []), [{ nodeId: 'app', tier, replicas }]);
    const result = evaluate({ doc }, bundlesFor(B10_01));
    if (!result.valid) throw new Error('invalid');
    expect(result.cost).toMatchObject({ totalMicroUsd: cost });
    expect(result.verdict.overall).toBe(verdict);
    const slowest = result.regimes.baseline.latency.e2eMs;
    if (latency === null) expect(slowest).toBe('unstable');
    else expect(slowest).toBeCloseTo(latency, 2);
  });

  it('B10-01 follows the worked decisions as its limits move', () => {
    expect(bruteForce(B10_01)).toMatchObject({
      minimumMicroUsd: 216_240_000,
      winner: { index: 1 },
    });
    expect(bruteForce({ ...B10_01, latencyMs: 21 })).toMatchObject({
      minimumMicroUsd: 288_320_000,
      winner: { index: 2 },
      feasibleCount: 1,
    });
    expect(bruteForce({ ...B10_01, latencyMs: 20 }).status).toBe('INFEASIBLE');
    expect(bruteForce(b4('B4-3')).limiting).toEqual([
      {
        check: 'budget',
        nodeId: 'app',
        actual: 216_240_000,
        target: 200_000_000,
        unit: 'microUSD',
      },
    ]);
  });

  it('proves six cases impossible and keeps the two controls apart', () => {
    const { infeasible, controls } = readOracle<{
      infeasible: OracleEntry[];
      controls: OracleEntry[];
    }>('b4/oracle.json');
    expect(infeasible.map((e) => e.expected.status)).toEqual(Array(6).fill('INFEASIBLE'));
    expect(controls.map((e) => [e.case.id, e.expected.status])).toEqual([
      ['C-UNPRICED', 'INCOMPLETE'],
      ['C-TIE', 'OPTIMAL'],
    ]);
    // 1,200 RPS × 0.45 s × 2 functions = 1,080 concurrent executions on an account limit of 1,000.
    expect(infeasible[3]?.expected.limiting[0]).toMatchObject({
      check: 'throughput',
      actual: 1.08,
    });
  });
});
