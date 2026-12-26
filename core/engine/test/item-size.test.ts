import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { i1, node, run } from './helpers.js';

// A§8.9 · DynamoDB bills reads and writes in blocks of their own size (errata 2026-12-26).

/** I1 (800 reads, 200 writes/s) on a table its service reads, and a worker behind a queue writes. */
function table(payloadKB: number, reads: Partial<EdgeSpec> = {}, writes: Partial<EdgeSpec> = {}) {
  const doc = i1();
  doc.workload.payloadKB = payloadKB;
  const cache = doc.nodes.find((n) => n.type === 'cache')!.id;
  doc.nodes = doc.nodes.filter((n) => n.id !== cache);
  const db = node(doc, 'db');
  Object.assign(db, { type: 'nosql', variant: 'nosql.dynamodb', config: {} });
  delete db.tier;
  doc.edges = doc.edges.filter((e) => ![e.source, e.target].some((x) => x === cache || x === 'db'));
  doc.nodes.push(
    { id: 'q', type: 'queue', variant: 'queue.sqs', label: 'Q', config: {} },
    {
      id: 'w',
      type: 'worker',
      variant: 'worker.fargate',
      tier: 'worker',
      label: 'W',
      config: { replicas: 4 },
    },
  );
  const edge = (source: string, target: string, carries: 'reads' | 'writes', more = {}) =>
    doc.edges.push({
      id: `${source}__${target}`,
      source,
      target,
      mode: target === 'q' || source === 'q' ? 'async' : 'sync',
      carries,
      ...more,
    });
  edge('app', 'db', 'reads', reads);
  edge('app', 'q', 'writes');
  edge('q', 'w', 'writes');
  edge('w', 'db', 'writes', writes);
  return doc;
}
const units = (doc: ArchitectureDoc) => {
  const { cost } = run(doc);
  if (cost.status !== 'AVAILABLE') throw new Error('no cost');
  const of = (item: string) => cost.lines.find((l) => l.nodeId === 'db' && l.item === item)!;
  // Units a request, from millions of units a month.
  return [
    (of('Read request units').quantity * 1e6) / 2628000 / 800,
    (of('Write request units').quantity * 1e6) / 2628000 / 200,
  ].map((n) => Number(n.toFixed(6)));
};

describe('the size of an item', () => {
  it('small writes beside large reads are billed small, and the other way round', () => {
    expect(units(table(4))).toEqual([0.5, 4]);
    expect(units(table(4, {}, { payloadKB: 1 }))).toEqual([0.5, 1]);
    expect(units(table(1, { payloadKB: 8 }))).toEqual([1, 1]);
  });

  it.each([1, 3, 4, 7, 40, 200])('%i KB is never a block more than it is', (kb) => {
    // A rate that is no whole number is what made 4 KB come out as 4.000000000000001.
    const doc = table(kb);
    doc.workload.rps = 1000.0208333333333;
    doc.workload.readShare = 0.7;
    const { cost } = run(doc);
    if (cost.status !== 'AVAILABLE') throw new Error('no cost');
    const line = cost.lines.find((l) => l.nodeId === 'db' && l.item === 'Write request units')!;
    expect((line.quantity * 1e6) / 2628000 / (1000.0208333333333 * 0.3)).toBeCloseTo(kb, 6);
  });
});
