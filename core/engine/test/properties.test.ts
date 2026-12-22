import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { bundles, i1, node, valid } from './helpers.js';

const design = (rps: number, readShare: number, hitRatio: number) => {
  const doc = i1();
  doc.workload.rps = rps;
  doc.workload.readShare = readShare;
  node(doc, 'cache').config['hitRatio'] = hitRatio;
  return doc;
};
const unit = fc.double({ min: 0, max: 1, noNaN: true });
const rps = fc.double({ min: 0, max: 5000, noNaN: true });

describe('engine properties', () => {
  it('is deterministic', () => {
    fc.assert(
      fc.property(rps, unit, unit, (r, s, h) => {
        const doc = design(r, s, h);
        expect(evaluate({ doc }, bundles)).toEqual(
          evaluate({ doc: JSON.parse(JSON.stringify(doc)) }, bundles),
        );
      }),
      { numRuns: 25 },
    );
  });

  it('conserves flow: clients seed R, the gateway forwards all of it, the store sees reads by miss ratio', () => {
    fc.assert(
      fc.property(rps, unit, unit, (r, s, h) => {
        const nodes = valid(evaluate({ doc: design(r, s, h) }, bundles)).regimes.baseline.nodes;
        const tol = 1e-9 * Math.max(1, r);
        const lb = nodes['lb']?.offered;
        expect(Math.abs((lb?.readRps ?? 0) + (lb?.writeRps ?? 0) - r)).toBeLessThanOrEqual(tol);
        expect(Math.abs((nodes['db']?.offered.readRps ?? 0) - r * s * (1 - h))).toBeLessThanOrEqual(
          tol,
        );
        expect(Math.abs((nodes['db']?.offered.writeRps ?? 0) - (r - r * s))).toBeLessThanOrEqual(
          tol,
        );
      }),
      { numRuns: 50 },
    );
  });

  it('is monotone in load: more RPS never lowers utilisation, latency or cost', () => {
    fc.assert(
      fc.property(rps, rps, unit, (a, b, s) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const x = valid(evaluate({ doc: design(lo, s, 0.75) }, bundles));
        const y = valid(evaluate({ doc: design(hi, s, 0.75) }, bundles));
        const rho = (r: typeof x) => r.regimes.baseline.nodes['db']?.rho as number;
        expect(rho(y)).toBeGreaterThanOrEqual(rho(x) - 1e-12);
        const e2e = (r: typeof x) => r.regimes.baseline.latency.e2eMs;
        if (typeof e2e(x) === 'number' && typeof e2e(y) === 'number')
          expect(e2e(y) as number).toBeGreaterThanOrEqual((e2e(x) as number) - 1e-9);
        const cost = (r: typeof x) => (r.cost.status === 'AVAILABLE' ? r.cost.totalMicroUsd : 0);
        expect(cost(y)).toBeGreaterThanOrEqual(cost(x));
      }),
      { numRuns: 50 },
    );
  });
});
