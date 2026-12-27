import type { ArchitectureDoc, NodeSpec, StandsFor } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';

import { canonicalise, inputHashOf } from '../src/index.js';
import { bundles, i1, node, run } from './helpers.js';

// A§8.9 (errata 2026-12-26): a system someone else runs costs nothing itself; the data sent to it does.

const GIB_KB = 1048576;
const MONTH = 2628000;

/** I1 (800 reads and 200 writes/s, 2 KB) whose service also calls `count` outside systems on every request. */
function withOutside(
  standsFor: StandsFor | undefined,
  {
    count = 1,
    payloadKB,
    from = 'app',
  }: { count?: number; payloadKB?: number; from?: string } = {},
): ArchitectureDoc {
  const doc = i1();
  for (let i = 1; i <= count; i += 1) {
    const id = `ext${i}`;
    doc.nodes.push({
      id,
      type: 'compute',
      variant: 'compute.fargate',
      tier: 'compute.small',
      label: 'Outside',
      config: { replicas: 2, cpuMsPerRequest: 0.4, ioOverheadMs: 100 },
      ...(standsFor === undefined ? {} : { standsFor }),
    } as NodeSpec);
    doc.edges.push({
      id: `${from}__${id}`,
      source: from,
      target: id,
      mode: 'sync',
      carries: 'both',
      share: { read: 1, write: 1 },
      ...(payloadKB === undefined ? {} : { payloadKB }),
    });
  }
  return doc;
}
const linesOf = (doc: ArchitectureDoc) => {
  const { cost } = run(doc);
  if (cost.status !== 'AVAILABLE') throw new Error('no cost');
  return cost.lines;
};
const priced = (doc: ArchitectureDoc, priceId: string, nodeId = 'app') =>
  linesOf(doc).filter((l) => l.priceRefs[0].priceId === priceId && l.nodeId === nodeId);

describe('outside systems', () => {
  it.each(['payment', 'third_party'] as const)('a %s costs nothing itself', (standsFor) => {
    expect(linesOf(withOutside(standsFor)).filter((l) => l.nodeId === 'ext1')).toEqual([]);
    expect(linesOf(withOutside(undefined)).filter((l) => l.nodeId === 'ext1')).toHaveLength(1);
  });

  it('the data sent to it is billed as internet and NAT traffic, for every call', () => {
    const doc = withOutside('third_party', { count: 3, payloadKB: 10 });
    const gb = (1000 * 3 * 10 * MONTH) / GIB_KB;
    const sent = priced(doc, 'aws.dataTransfer.internetOut');
    expect(sent).toHaveLength(3);
    expect(sent.reduce((sum, l) => sum + l.quantity, 0)).toBeCloseTo(gb, 6);
    const nat = priced(doc, 'chart.nat.data');
    expect(nat.reduce((sum, l) => sum + l.quantity, 0)).toBeCloseTo(gb, 6);
    expect(nat.reduce((sum, l) => sum + l.microUsd, 0) / 1e6).toBeCloseTo(gb * 0.05, 2);
  });

  it('a design pays for its NAT gateways once, however many systems it calls', () => {
    const doc = withOutside('payment', { count: 3 });
    const base = priced(doc, 'chart.nat.base');
    expect(base).toHaveLength(1);
    expect(base[0]).toMatchObject({ quantity: 2, microUsd: 65_700_000 });
  });

  it('a connection without a size of its own sends the workload payload', () => {
    const [line] = priced(withOutside('third_party'), 'aws.dataTransfer.internetOut');
    expect(line?.quantity).toBeCloseTo((1000 * 2 * MONTH) / GIB_KB, 6);
  });

  it('a function outside the VPC needs no NAT gateway, one that reaches a database does', () => {
    const doc = withOutside('third_party');
    const app = node(doc, 'app');
    Object.assign(app, { type: 'serverless', variant: 'serverless.lambda', config: {} });
    delete app.tier;
    expect(priced(doc, 'chart.nat.base')).toHaveLength(1);
    // Without its cache, and with a store that is not in the VPC, nothing keeps it there.
    const cache = doc.nodes.find((n) => n.type === 'cache')?.id;
    doc.nodes = doc.nodes.filter((n) => n.id !== cache);
    doc.edges = doc.edges.filter((e) => e.source !== cache && e.target !== cache);
    Object.assign(node(doc, 'db'), { type: 'nosql', variant: 'nosql.dynamodb', config: {} });
    delete node(doc, 'db').tier;
    expect(priced(doc, 'chart.nat.base')).toEqual([]);
    expect(priced(doc, 'aws.dataTransfer.internetOut')).toHaveLength(1);
  });

  it('designs that call nothing outside keep their cost', () => {
    const before = linesOf(i1());
    expect(before.some((l) => l.priceRefs[0].priceId.startsWith('chart.nat'))).toBe(false);
  });

  it('what a component stands for is part of the input when the cost depends on it', () => {
    const hash = (doc: ArchitectureDoc) =>
      inputHashOf(canonicalise(doc, undefined, bundles), bundles);
    expect(hash(withOutside('payment'))).not.toBe(hash(withOutside(undefined)));
    const scheduled = i1();
    node(scheduled, 'client').standsFor = 'schedule';
    expect(hash(scheduled)).toBe(hash(i1()));
  });
});
