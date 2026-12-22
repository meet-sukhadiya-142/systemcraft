import type { ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { deleteSelection, setSelectedEdgeMode } from './commands';
import { useEditor } from './store';

vi.mock('sonner', () => ({ toast: vi.fn() }));

const load = (readOnly: boolean) =>
  useEditor.getState().load({
    projectId: 'prj_test',
    userId: 'usr_test',
    readOnly,
    versionId: 'ver_test',
    doc: JSON.parse(JSON.stringify(i1)) as ArchitectureDoc,
    inputOrigins: {},
    state: 'verified',
    at: '2026-12-18T00:00:00.000Z',
  });

describe('editor commands for viewers', () => {
  beforeEach(() => vi.mocked(toast).mockClear());

  it('deletes with an Undo toast for editors', () => {
    load(false);
    useEditor.getState().select({ nodes: ['db'] });
    deleteSelection();
    expect(useEditor.getState().doc.nodes.some((n) => n.id === 'db')).toBe(false);
    expect(toast).toHaveBeenCalledOnce();
  });

  it('names what a mixed delete removed', () => {
    load(false);
    const { doc } = useEditor.getState();
    useEditor.getState().select({ nodes: ['db', 'cache'], edges: [doc.edges[0]!.id] });
    deleteSelection();
    expect(vi.mocked(toast).mock.calls[0]![0]).toBe('Deleted 2 components and 1 connection');
  });

  it('places a duplicate clear of every node', () => {
    load(false);
    useEditor.getState().select({ nodes: ['db'] });
    useEditor.getState().duplicateSelection();
    const { doc, selection } = useEditor.getState();
    const copy = doc.layout[selection.nodes[0]!]!;
    for (const node of doc.nodes.filter((n) => n.id !== selection.nodes[0])) {
      const at = doc.layout[node.id]!;
      expect(Math.abs(at.x - copy.x) >= NODE_WIDTH || Math.abs(at.y - copy.y) >= NODE_HEIGHT).toBe(
        true,
      );
    }
  });

  it('changes nothing and claims nothing when read-only', () => {
    load(true);
    const before = useEditor.getState().doc;
    useEditor.getState().select({ nodes: ['db'], edges: [before.edges[0]!.id] });
    deleteSelection();
    setSelectedEdgeMode(before.edges[0]!.mode === 'sync' ? 'async' : 'sync');
    expect(useEditor.getState().doc).toBe(before);
    expect(toast).not.toHaveBeenCalled();
  });
});
