import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDoc, state } from '../../test/store';
import { setPreviewSubmitter } from '../store/preview';
import { useProjectStore } from '../store/projectStore';
import { setAutosaveEnabled } from '../store/sync';
import { toDoc, type DocMaps } from '../store/toDoc';
import { redo, undo } from '../store/undo';
import { computeTidyLayout, tidyLayout } from './tidy';

// E2-D1-03 tidy (`L`): a deterministic elkjs layered layout applied as one undoable, layout-only edit.

beforeEach(() => {
  setAutosaveEnabled(false);
  loadDoc();
});

afterEach(() => {
  setPreviewSubmitter(null);
  setAutosaveEnabled(true);
});

function reversed(doc: DocMaps): DocMaps {
  return {
    ...doc,
    nodesById: Object.fromEntries(Object.entries(doc.nodesById).reverse()),
    edgesById: Object.fromEntries(Object.entries(doc.edgesById).reverse()),
    nodeOrder: [...doc.nodeOrder].reverse(),
    edgeOrder: [...doc.edgeOrder].reverse(),
  };
}

describe('tidy', () => {
  it('gives the same positions for the same document, twice and in any array order', async () => {
    const { doc } = state();
    const first = await computeTidyLayout(doc);
    expect(Object.keys(first).sort()).toEqual([...doc.nodeOrder].sort());
    expect(await computeTidyLayout(doc)).toEqual(first);
    expect(await computeTidyLayout(reversed(doc))).toEqual(first);
  });

  it('lays the graph out left to right: every edge of the acyclic I1 graph points right', async () => {
    const { doc } = state();
    const positions = await computeTidyLayout(doc);
    for (const edge of Object.values(doc.edgesById)) {
      expect(positions[edge.source]?.x, edge.id).toBeLessThan(positions[edge.target]?.x ?? -1);
    }
  });

  it('is one undoable edit of layout only, and never reaches the preview hook', async () => {
    const submit = vi.fn();
    setPreviewSubmitter(submit);
    const before = structuredClone(toDoc(state().doc));

    expect(await tidyLayout()).toBe(true);
    const after = toDoc(state().doc);
    expect(after.layout).not.toEqual(before.layout);
    expect({ ...after, layout: before.layout }).toEqual(before);
    const { pending } = state().sync;
    expect(pending).toHaveLength(1);
    expect(pending[0]?.patches.every((patch) => patch.path[0] === 'layout')).toBe(true);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);

    await undo();
    expect(toDoc(state().doc)).toEqual(before);
    await redo();
    expect(toDoc(state().doc)).toEqual(after);
    // Already tidy: no new step.
    expect(await tidyLayout()).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });
});
