import type { ArchitectureDoc, InputOrigins } from '@systemcraft/domain';
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import { beforeEach, describe, expect, it } from 'vitest';
import { movedOrigins } from './origins';
import { rebase } from './rebase';
import { useEditor } from './store';

const doc = b4 as unknown as ArchitectureDoc;
const at = (d: ArchitectureDoc, id: string) => d.edges.findIndex((e) => e.id === id);
const shared = doc.edges.filter((e) => e.share);
const [first, second] = [shared[0]!, shared[1]!];
const pointer = (d: ArchitectureDoc, id: string) => `/edges/${at(d, id)}/share/write`;
const origins: InputOrigins = {
  '/workload/rps': 'user',
  [pointer(doc, first.id)]: 'assumed',
  [pointer(doc, second.id)]: 'user',
};

describe('AIA-10 the origin of a value stays with its connection', () => {
  beforeEach(() => {
    useEditor.setState({ doc: structuredClone(doc), inputOrigins: origins, readOnly: false });
  });

  it('when another connection is deleted', () => {
    const { select, removeSelection } = useEditor.getState();
    select({ nodes: [], edges: [doc.edges[0]!.id, first.id] });
    removeSelection();
    const after = useEditor.getState();
    expect(after.inputOrigins).toEqual({
      '/workload/rps': 'user',
      [pointer(after.doc, second.id)]: 'user',
    });
    expect(at(after.doc, second.id)).toBe(at(doc, second.id) - 2);
  });

  it('when a new design with the same connection is put on the canvas', () => {
    const next = { ...doc, edges: [...doc.edges].reverse() };
    useEditor.getState().applyDoc(next);
    expect(useEditor.getState().inputOrigins).toEqual(movedOrigins(doc, next, origins));
    expect(useEditor.getState().inputOrigins[pointer(next, first.id)]).toBe('assumed');
  });

  it('when both sides changed the design', () => {
    const base = { doc, inputOrigins: origins };
    const theirDoc = { ...doc, edges: doc.edges.slice(1) };
    const theirs = { doc: theirDoc, inputOrigins: movedOrigins(doc, theirDoc, origins) };
    const mine = { doc, inputOrigins: { ...origins, [pointer(doc, first.id)]: 'user' as const } };
    const merged = rebase(base, theirs, mine);
    expect(merged.inputOrigins).toEqual({
      '/workload/rps': 'user',
      [pointer(merged.doc, first.id)]: 'user',
      [pointer(merged.doc, second.id)]: 'user',
    });
  });
});
