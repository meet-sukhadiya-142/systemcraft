import type { ArchitectureDoc } from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5Json from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6Json from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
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

/** Rebuilds every object with its keys in reverse order: same JSON value, different key order. */
const reverseKeys = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(reverseKeys)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([k, v]) => [k, reverseKeys(v)]),
        )
      : value;

/** I1 with a second, identical app service behind the load balancer: two paths tie on latency. */
function twinApps(): ArchitectureDoc {
  const doc = i1();
  doc.nodes.push({ ...node(doc, 'app'), id: 'app2', label: 'App service 2' });
  for (const edge of doc.edges.filter((e) => e.source === 'app' || e.target === 'app')) {
    doc.edges.push({
      ...edge,
      id: edge.id.replace('app', 'app2'),
      source: edge.source === 'app' ? 'app2' : edge.source,
      target: edge.target === 'app' ? 'app2' : edge.target,
    });
  }
  return doc;
}

/** I1 plus a worker no client reaches, so the result carries a warning that names it. */
function idleNode(): ArchitectureDoc {
  const doc = i1();
  doc.nodes.push({ ...node(doc, 'app'), id: 'spare', label: 'Spare app' });
  return doc;
}

describe('B7 invariance (A§2.8): labels and JSON or edge order never change the result', () => {
  const samples: [string, () => ArchitectureDoc][] = [
    ['I1', i1],
    ['twin apps', twinApps],
    ['I1 with an idle node', idleNode],
    ['B3', () => JSON.parse(JSON.stringify(b3Json)) as ArchitectureDoc],
    ['B4', () => JSON.parse(JSON.stringify(b4Json)) as ArchitectureDoc],
    ['B5', () => JSON.parse(JSON.stringify(b5Json)) as ArchitectureDoc],
    ['B6', () => JSON.parse(JSON.stringify(b6Json)) as ArchitectureDoc],
  ];

  it.each(samples)('%s: reversed nodes, edges and keys give the same bits', (_name, make) => {
    const base = evaluate({ doc: make() }, bundles);
    const doc = make();
    doc.nodes.reverse();
    doc.edges.reverse();
    const shuffled = evaluate({ doc: reverseKeys(doc) }, bundles);
    expect(shuffled).toEqual(base);
    if (base.valid && shuffled.valid) expect(shuffled.resultHash).toBe(base.resultHash);
  });

  it.each(samples)('%s: renamed components give the same bits', (_name, make) => {
    const base = evaluate({ doc: make() }, bundles);
    const doc = make();
    for (const n of doc.nodes) n.label = `Renamed ${n.id}`;
    doc.name = 'Another name';
    expect(evaluate({ doc }, bundles)).toEqual(base);
  });

  it('twin apps: the critical path does not depend on edge order', () => {
    const forward = valid(evaluate({ doc: twinApps() }, bundles));
    const doc = twinApps();
    doc.edges.reverse();
    const backward = valid(evaluate({ doc }, bundles));
    expect(backward.regimes.baseline.latency).toEqual(forward.regimes.baseline.latency);
    expect(backward.resultHash).toBe(forward.resultHash);
  });
});
