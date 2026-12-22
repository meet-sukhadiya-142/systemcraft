import type { ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
