import type { ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { describe, expect, it } from 'vitest';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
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

describe('rebase: both sides added under the same new ID', () => {
  it('keeps both components, moving mine and its connection to fresh IDs', () => {
    const cache = base().nodes.find((n) => n.id === 'cache')!;
    const theirs = base();
    theirs.nodes.push({ ...cache, id: 'cache-2', label: 'Rate-limit cache' });
    theirs.layout['cache-2'] = { x: 10, y: 10 };
    const mine = base();
    mine.nodes.push({ ...cache, id: 'cache-2', label: 'Session cache' });
    mine.layout['cache-2'] = { x: 20, y: 20 };
    const app = mine.edges.find((e) => e.target === 'cache')!;
    mine.edges.push({ ...app, id: `${app.source}__cache-2`, target: 'cache-2' });

    const out = rebase(v(base()), v(theirs), v(mine));
    expect(out.conflicts).toEqual([]);
    const labels = Object.fromEntries(out.doc.nodes.map((n) => [n.label, n.id]));
    expect(labels['Rate-limit cache']).toBe('cache-2');
    const moved = labels['Session cache'];
    expect(moved).toBe('cache-3');
    expect(out.doc.layout['cache-2']).toEqual({ x: 10, y: 10 });
    // Both were placed on the same spot; mine moves to a free one so neither hides the other.
    const at = out.doc.layout[moved!]!;
    for (const [id, other] of Object.entries(out.doc.layout)) {
      if (id === moved) continue;
      const apart =
        Math.abs(at.x - other.x) >= NODE_WIDTH || Math.abs(at.y - other.y) >= NODE_HEIGHT;
      expect(apart, `${moved} overlaps ${id}`).toBe(true);
    }
    expect(
      out.doc.edges.some((e) => e.target === 'cache-3' && e.id === `${app.source}__cache-3`),
    ).toBe(true);
  });

  it('leaves an identical addition on both sides as one component', () => {
    const cache = base().nodes.find((n) => n.id === 'cache')!;
    const theirs = base();
    const mine = base();
    for (const doc of [theirs, mine]) {
      doc.nodes.push({ ...cache, id: 'cache-2', label: 'Same' });
      doc.layout['cache-2'] = { x: 1, y: 1 };
    }
    const out = rebase(v(base()), v(theirs), v(mine));
    expect(out.doc.nodes.filter((n) => n.label === 'Same')).toHaveLength(1);
  });
});
