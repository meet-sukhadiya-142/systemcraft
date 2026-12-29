import type { ArchitectureDoc } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { i1, node } from './helpers.js';
import { bundles } from './helpers.js';

const codes = (doc: unknown) => {
  const result = evaluate({ doc }, bundles);
  return result.valid ? [] : result.issues.filter((i) => i.severity === 'error').map((i) => i.code);
};
const edge = (
  source: string,
  target: string,
  extra: Partial<ArchitectureDoc['edges'][number]> = {},
) =>
  ({
    id: `${source}__${target}`,
    source,
    target,
    mode: 'sync',
    carries: 'auto',
    ...extra,
  }) as ArchitectureDoc['edges'][number];

describe('validation (V1–V11)', () => {
  it('accepts I1', () => {
    expect(codes(i1())).toEqual([]);
  });

  it('maps schema failures to issue codes with a field pointer', () => {
    const doc = i1() as unknown as { workload: { rps: unknown } };
    doc.workload.rps = 'lots';
    const result = evaluate({ doc }, bundles);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.issues[0]?.field).toBe('/workload/rps');
  });

  it('V2: needs a client entry point', () => {
    const doc = i1();
    doc.nodes = doc.nodes.filter((n) => n.id !== 'client');
    doc.edges = doc.edges.filter((e) => e.source !== 'client');
    expect(codes(doc)).toContain('E_NO_ENTRY');
  });

  it('V3: flags a disallowed pair but keeps the edge in the document', () => {
    const doc = i1();
    doc.edges.push(edge('client', 'db'));
    expect(codes(doc)).toContain('E_EDGE_PAIR');
  });

  it('V3: the disallowed-pair message uses "an" before a vowel (EDT-11)', () => {
    const doc = i1();
    doc.edges.find((e) => e.id === 'client__gw')!.mode = 'async';
    const result = evaluate({ doc }, bundles);
    const issue = result.valid ? undefined : result.issues.find((i) => i.code === 'E_EDGE_PAIR');
    expect(issue?.message).toBe('An entry cannot make an async call to an ingress');
  });

  it('V4: rejects a call cycle', () => {
    const doc = i1();
    doc.edges.push(edge('app', 'lb'));
    expect(codes(doc)).toEqual(expect.arrayContaining(['E_CYCLE']));
  });

  it('rejects unknown and undelivered variants instead of pricing them at $0', () => {
    const doc = i1();
    node(doc, 'cache').variant = 'cache.nope';
    expect(codes(doc)).toContain('E_UNKNOWN_TYPE');
  });

  it('V9: writes need a path to a store', () => {
    const doc = i1();
    doc.edges = doc.edges.filter((e) => e.id !== 'app__db');
    expect(codes(doc)).toContain('E_NO_WRITE_PATH');
  });

  it('V7: a read-only lookup cache whose store receives no writes needs no write path', () => {
    const doc = i1();
    doc.edges = doc.edges.filter((e) => e.id !== 'app__db');
    doc.workload.readShare = 1;
    expect(codes(doc)).toEqual([]);
    // As soon as writes are offered they need a path again.
    doc.workload.readShare = 0.99;
    expect(codes(doc)).toContain('E_NO_WRITE_PATH');
  });

  it('V7: writes converted to reads on the way in leave a lookup cache read-only (B.5 refcache)', () => {
    const doc = i1();
    doc.edges = doc.edges.filter((e) => e.id !== 'app__db');
    const lbApp = doc.edges.find((e) => e.id === 'lb__app');
    if (lbApp) lbApp.classMap = { write: { read: 1 } };
    expect(codes(doc)).toEqual([]);
  });

  it('V9: a client with a traffic share must route every class it sends', () => {
    const doc = i1();
    doc.nodes.push({
      id: 'mobile',
      type: 'client',
      variant: 'client.web',
      label: 'Mobile',
      config: { share: 1 },
    });
    expect(codes(doc)).toContain('E_ROUTING');
    node(doc, 'mobile').config['share'] = 0;
    expect(codes(doc)).toEqual([]);

    const reads = i1();
    reads.edges = reads.edges.map((e) => (e.id === 'client__gw' ? { ...e, carries: 'reads' } : e));
    expect(codes(reads)).toContain('E_ROUTING');
  });

  it('rejects config outside the variant schema', () => {
    const doc = i1();
    node(doc, 'app').config['replicas'] = -1;
    expect(codes(doc).length).toBeGreaterThan(0);
  });

  it('rejects a read share outside [0, 1]', () => {
    const doc = i1();
    doc.workload.readShare = 1.5;
    expect(codes(doc)).toContain('E_WORKLOAD_RANGE');
  });

  it('rejects scenarios this engine version does not evaluate', () => {
    const result = evaluate({ doc: i1(), scenario: { kind: 'whatif', changes: [] } }, bundles);
    expect(result.valid).toBe(false);
  });
});
