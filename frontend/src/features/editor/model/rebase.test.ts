import type { ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { describe, expect, it } from 'vitest';
import { rebase } from './rebase';

const base = (): ArchitectureDoc => JSON.parse(JSON.stringify(i1)) as ArchitectureDoc;
const v = (doc: ArchitectureDoc) => ({ doc, inputOrigins: {} });

describe('rebase', () => {
  it('replays my edits onto their concurrent changes by entity ID', () => {
    const theirs = base();
    theirs.nodes.find((n) => n.id === 'cache')!.label = 'Redis';
    theirs.workload.rps = 1200;
    const mine = base();
    mine.nodes.find((n) => n.id === 'db')!.label = 'Primary DB';
    mine.constraints.monthlyBudgetUsd = 2000;

    const out = rebase(v(base()), v(theirs), v(mine));
    expect(out.conflicts).toEqual([]);
    expect(out.doc.nodes.find((n) => n.id === 'cache')!.label).toBe('Redis');
    expect(out.doc.nodes.find((n) => n.id === 'db')!.label).toBe('Primary DB');
    expect(out.doc.workload.rps).toBe(1200);
    expect(out.doc.constraints.monthlyBudgetUsd).toBe(2000);
  });

  it('keeps both sides additions and my deletes', () => {
    const theirs = base();
    theirs.nodes.push({ ...theirs.nodes[0]!, id: 'client-2', label: 'Mobile' });
    theirs.layout['client-2'] = { x: 1, y: 2 };
    const mine = base();
    mine.nodes = mine.nodes.filter((n) => n.id !== 'cache');
    mine.edges = mine.edges.filter((e) => e.source !== 'cache' && e.target !== 'cache');
    delete mine.layout.cache;

    const out = rebase(v(base()), v(theirs), v(mine));
    const ids = out.doc.nodes.map((n) => n.id);
    expect(ids).toContain('client-2');
    expect(ids).not.toContain('cache');
    expect(out.doc.edges.some((e) => e.source === 'cache' || e.target === 'cache')).toBe(false);
    expect(out.doc.layout['client-2']).toEqual({ x: 1, y: 2 });
    expect(out.doc.layout.cache).toBeUndefined();
  });

  it('asks only when an entity I edited was deleted there, then honours the answer', () => {
    const theirs = base();
    theirs.nodes = theirs.nodes.filter((n) => n.id !== 'cache');
    theirs.edges = theirs.edges.filter((e) => e.source !== 'cache' && e.target !== 'cache');
    delete theirs.layout.cache;
    const mine = base();
    mine.nodes.find((n) => n.id === 'cache')!.label = 'Hot cache';

    const asked = rebase(v(base()), v(theirs), v(mine));
    expect(asked.conflicts).toEqual([{ kind: 'node', id: 'cache', label: 'Hot cache' }]);

    const kept = rebase(v(base()), v(theirs), v(mine), 'keep');
    expect(kept.doc.nodes.find((n) => n.id === 'cache')?.label).toBe('Hot cache');
    expect(kept.doc.layout.cache).toEqual(base().layout.cache);
    // Its connections, deleted along with it there, come back with it.
    expect(kept.doc.edges.map((e) => e.id)).toEqual(
      expect.arrayContaining(['app__cache', 'cache__db']),
    );

    const discarded = rebase(v(base()), v(theirs), v(mine), 'discard');
    expect(discarded.doc.nodes.some((n) => n.id === 'cache')).toBe(false);
    expect(discarded.doc.edges.some((e) => e.source === 'cache' || e.target === 'cache')).toBe(
      false,
    );
    expect(discarded.conflicts).toEqual([]);
  });

  it('accepts their delete of an entity I did not touch', () => {
    const theirs = base();
    theirs.edges = theirs.edges.filter((e) => e.id !== 'app__cache');
    const out = rebase(v(base()), v(theirs), v(base()));
    expect(out.conflicts).toEqual([]);
    expect(out.doc.edges.map((e) => e.id)).not.toContain('app__cache');
  });
});
