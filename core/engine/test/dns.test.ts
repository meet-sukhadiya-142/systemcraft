import type { ArchitectureDoc } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { bundles, i1, run } from './helpers.js';

// E5 · Route 53 answers for the name of whatever users reach first, which may be an edge service (errata 2026-12-27).

/** I1 behind CloudFront, with Route 53 in front of `entry` when given. */
function fronted(
  entry?: 'cdn.cloudfront' | 'waf.webAcl' | 'dns.globalAccelerator',
): ArchitectureDoc {
  const doc = i1();
  const add = (id: string, variant: string) => {
    const found = bundles.catalog.variants.find((v) => v.id === variant)!;
    doc.nodes.push({ id, type: found.family, variant, label: id, config: {} } as never);
  };
  const link = (source: string, target: string) =>
    doc.edges.push({ id: `${source}__${target}`, source, target, mode: 'sync', carries: 'both' });
  doc.edges = doc.edges.filter((e) => e.source !== 'client');
  add('front', entry ?? 'cdn.cloudfront');
  link('front', 'gw');
  if (entry) {
    add('names', 'dns.route53');
    link('client', 'names');
    link('names', 'front');
  } else link('client', 'front');
  return doc;
}

describe('Route 53 in front of an edge service', () => {
  it.each(['cdn.cloudfront', 'waf.webAcl', 'dns.globalAccelerator'] as const)('%s', (variant) => {
    const result = evaluate({ doc: fronted(variant) }, bundles);
    expect(result.valid ? [] : result.issues.map((i) => i.code)).toEqual([]);
  });

  it('bills only the answers that no CDN sends as internet traffic', () => {
    const egress = (doc: ArchitectureDoc) => {
      const { cost } = run(doc);
      if (cost.status !== 'AVAILABLE') throw new Error();
      return cost.lines
        .filter((l) => l.nodeId === 'client')
        .reduce((sum, l) => sum + Number(l.quantity), 0);
    };
    expect(egress(fronted())).toBe(0);
    expect(egress(fronted('cdn.cloudfront'))).toBe(0);
    expect(egress(fronted('waf.webAcl'))).toBeCloseTo(egress(i1()), 6);
    // Half of the names lead to the CDN, half straight to the gateway.
    const half = fronted('cdn.cloudfront');
    const straight = { id: 'names__gw', source: 'names', target: 'gw', mode: 'sync' } as const;
    half.edges.push({ ...straight, carries: 'both' });
    expect(egress(half)).toBeCloseTo(egress(i1()) / 2, 6);
  });

  it('adds what names cost and nothing else: the load behind it stays the same', () => {
    const [plain, named] = [run(fronted()), run(fronted('cdn.cloudfront'))];
    if (plain.cost.status !== 'AVAILABLE' || named.cost.status !== 'AVAILABLE') throw new Error();
    const { names, ...rest } = named.cost.byNode;
    expect(names).toBeGreaterThan(0);
    expect(rest).toEqual(plain.cost.byNode);
    for (const id of ['front', 'gw', 'app', 'db'])
      expect(named.regimes.baseline.nodes[id]?.offered, id).toEqual(
        plain.regimes.baseline.nodes[id]?.offered,
      );
  });
});
