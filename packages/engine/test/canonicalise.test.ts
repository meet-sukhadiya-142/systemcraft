import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex, type Bundles } from '@systemcraft/domain';
import { canonicalise, evaluate } from '../src/index.js';
import { bundles, i1Doc } from './support.js';

// E1-D1-03, A§8.2: what changes inputHash and what never does.

const hashOf = (doc = i1Doc(), b: Bundles = bundles) => canonicalise({ doc }, b).inputHash;

describe('canonicalise', () => {
  it('keeps inputHash when a label, the name or the layout changes', () => {
    const doc = i1Doc();
    doc.name = 'Renamed';
    doc.id = 'other-id';
    doc.nodes[0] = { ...doc.nodes[0]!, label: 'Shoppers' };
    doc.layout = { ...doc.layout, db: { x: 1, y: 2 } };
    expect(hashOf(doc)).toBe(hashOf());
  });

  it('keeps inputHash when nodes and edges are permuted', () => {
    const doc = i1Doc();
    doc.nodes.reverse();
    doc.edges.reverse();
    expect(hashOf(doc)).toBe(hashOf());
  });

  it('hashes an omitted default and the explicit default identically', () => {
    const doc = i1Doc();
    const lb = doc.nodes.find((node) => node.id === 'lb')!;
    lb.config = { ...lb.config, ruleCount: 10 };
    expect(hashOf(doc)).toBe(hashOf());
  });

  it('changes inputHash when a tier, a capacity entry or the pricing snapshot changes', () => {
    const doc = i1Doc();
    doc.nodes.find((node) => node.id === 'db')!.tier = 'sql.medium';
    expect(hashOf(doc)).not.toBe(hashOf());
    const capacity = bundles.catalog.capacity.map((entry) =>
      entry.dimension === 'readsPerSec' && entry.tier === 'sql.small'
        ? { ...entry, value: 501 }
        : entry,
    );
    const catalog = {
      ...bundles.catalog,
      capacity,
      digest: sha256Hex(canonicalJson({ ...bundles.catalog, capacity })),
    };
    expect(hashOf(i1Doc(), { ...bundles, catalog })).not.toBe(hashOf());
    const pricing = { ...bundles.pricing, digest: '1'.repeat(64) };
    expect(hashOf(i1Doc(), { ...bundles, pricing })).not.toBe(hashOf());
  });

  it('is identical when the same input is hashed twice', () => {
    expect(canonicalise({ doc: i1Doc() }, bundles)).toEqual(
      canonicalise({ doc: i1Doc() }, bundles),
    );
  });

  it('treats a 1× surge as the original input', () => {
    const plain = canonicalise({ doc: i1Doc() }, bundles).inputHash;
    expect(
      canonicalise(
        { doc: i1Doc(), scenario: { kind: 'surge', multiplier: 1, mode: 'sustained' } },
        bundles,
      ).inputHash,
    ).toBe(plain);
    expect(
      canonicalise(
        { doc: i1Doc(), scenario: { kind: 'surge', multiplier: 3, mode: 'sustained' } },
        bundles,
      ).inputHash,
    ).not.toBe(plain);
  });
});

describe('numeric guard', () => {
  it('rejects NaN and Infinity with E_NUMERIC_RANGE instead of hashing them', () => {
    const doc = i1Doc();
    doc.workload.rps = Number.NaN;
    expect(evaluate({ doc }, bundles)).toEqual({
      valid: false,
      issues: [expect.objectContaining({ code: 'E_NUMERIC_RANGE', field: '/workload/rps' })],
    });
  });
});
