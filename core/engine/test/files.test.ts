import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { evaluate } from '../src/index.js';
import { describe, expect, it } from 'vitest';
import { bundles, i1, run } from './helpers.js';

// A§8.9 · object storage bills files, not the records in them.

/** I1 whose 200 writes/s also go through a queue and a worker into object storage. */
function logged(change: Partial<EdgeSpec> = {}): ArchitectureDoc {
  const doc = i1();
  const add = (id: string, type: string, variant: string, tier?: string) =>
    doc.nodes.push({
      id,
      type,
      variant,
      label: id,
      config: {},
      ...(tier ? { tier } : {}),
    } as ArchitectureDoc['nodes'][number]);
  add('logq', 'queue', 'queue.sqs');
  add('writer', 'worker', 'worker.fargate', 'worker');
  add('files', 'objectStorage', 'objectStorage.s3');
  const edge = (source: string, target: string, mode: 'sync' | 'async', more = {}) =>
    doc.edges.push({
      id: `${source}__${target}`,
      source,
      target,
      mode,
      carries: 'writes',
      ...more,
    });
  edge('app', 'logq', 'async');
  edge('logq', 'writer', 'async');
  edge('writer', 'files', 'sync', change);
  return doc;
}
const puts = (doc: ArchitectureDoc) => {
  const { cost } = run(doc);
  if (cost.status !== 'AVAILABLE') throw new Error('no cost');
  return cost.lines.find((l) => l.nodeId === 'files' && l.item === 'PUT requests')!;
};

describe('items per file', () => {
  it('each item is a file unless the connection says otherwise', () => {
    expect(puts(logged()).quantity).toBeCloseTo((200 * 2628000) / 1000, 6);
    expect(puts(logged({ itemsPerFile: 1 })).microUsd).toBe(puts(logged()).microUsd);
  });

  it('collected items are one request a file: cost and load fall, the data does not', () => {
    const [one, many] = [run(logged()), run(logged({ itemsPerFile: 100 }))];
    expect(puts(logged({ itemsPerFile: 100 })).microUsd * 100).toBe(puts(logged()).microUsd);
    const [a, b] = [one, many].map((r) => r.regimes.baseline.nodes['files']!);
    expect(b!.offered.writeRps).toBeCloseTo(2);
    expect(b!.offered.bytesPerSec).toBe(a!.offered.bytesPerSec);
    expect(Number(b!.rho)).toBeLessThan(Number(a!.rho));
    expect(many.regimes.baseline.nodes['writer']).toEqual(one.regimes.baseline.nodes['writer']);
  });

  it('means nothing into anything else, and must be 1 or more', () => {
    const doc = logged();
    doc.edges.find((e) => e.id === 'logq__writer')!.itemsPerFile = 100;
    expect(run(doc).regimes).toEqual(run(logged()).regimes);
    const wrong = evaluate({ doc: logged({ itemsPerFile: 0.5 }) }, bundles);
    expect(wrong.valid ? [] : wrong.issues.map((i) => i.code)).toEqual(['E_CONFIG_RANGE']);
  });
});
