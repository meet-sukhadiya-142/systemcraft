import type { ArchitectureDoc, VersionDetail } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/shared/api/client';
import { fetchVersion } from '@/shared/api/queries';
import { useEditor } from '../model/store';
import { flush, resetAutosave } from './autosave';

vi.mock('@/shared/api/client', async (actual) => ({
  ...(await actual<typeof import('@/shared/api/client')>()),
  api: vi.fn(),
}));
vi.mock('@/shared/api/queries', () => ({ fetchVersion: vi.fn() }));

const i1Doc = () => JSON.parse(JSON.stringify(i1)) as ArchitectureDoc;
const stale = (head: string) =>
  new ApiError(409, 'E_STALE_PARENT', 'Head moved', [{ field: '/parentId', expected: head }]);
const version = (versionId: string, doc: ArchitectureDoc): VersionDetail =>
  ({
    versionId,
    doc,
    inputOrigins: {},
    state: 'verified',
    createdAt: '2026-12-23T00:00:00.000Z',
  }) as VersionDetail;

/** Loads I1 and adds a cache, which takes the ID `cache-2`. */
function addCache() {
  useEditor.getState().load({
    projectId: 'prj_test',
    userId: 'usr_test',
    readOnly: false,
    versionId: 'ver_base',
    doc: i1Doc(),
    inputOrigins: {},
    state: 'verified',
    at: '2026-12-23T00:00:00.000Z',
  });
  const cache = useEditor.getState().doc.nodes.find((n) => n.id === 'cache')!;
  // addNode assigns its own ID, so the copied one is replaced.
  return useEditor.getState().addNode({ ...cache, family: 'cache' }, { x: 0, y: 0 });
}

const posts = () => vi.mocked(api).mock.calls.filter(([method]) => method === 'POST');

describe('autosave after a stale parent', () => {
  beforeEach(() => {
    resetAutosave();
    vi.mocked(api).mockReset();
    vi.mocked(fetchVersion).mockReset();
  });

  it('r2: keeps both caches when another tab added a different one under the same ID', async () => {
    expect(addCache()).toBe('cache-2');
    const other = structuredClone(useEditor.getState().doc);
    other.nodes.find((n) => n.id === 'cache-2')!.label = 'Rate-limit cache';
    vi.mocked(fetchVersion).mockResolvedValue(version('ver_theirs', other));
    vi.mocked(api)
      .mockRejectedValueOnce(stale('ver_theirs'))
      .mockResolvedValueOnce({ versionId: 'ver_merged', state: 'verified' });

    await flush();

    expect(posts()).toHaveLength(2);
    const saved = posts()[1]![2] as { parentId: string; doc: ArchitectureDoc };
    expect(saved.parentId).toBe('ver_theirs');
    expect(saved.doc.nodes.filter((n) => n.id.startsWith('cache')).map((n) => n.id)).toEqual([
      'cache',
      'cache-2',
      'cache-3',
    ]);
    expect(saved.doc.nodes.find((n) => n.id === 'cache-2')!.label).toBe('Rate-limit cache');
  });

  it('adopts its own save whose answer was lost instead of duplicating it', async () => {
    addCache();
    const sent = structuredClone(useEditor.getState().doc);
    vi.mocked(api).mockRejectedValueOnce(new ApiError(0, 'E_NETWORK', 'Cannot reach the server.'));
    await flush();
    expect(useEditor.getState().saveError).not.toBeNull();

    vi.mocked(fetchVersion).mockResolvedValue(version('ver_mine', sent));
    vi.mocked(api).mockRejectedValueOnce(stale('ver_mine'));
    await flush();

    const s = useEditor.getState();
    expect(posts()).toHaveLength(2);
    expect(s.headVersionId).toBe('ver_mine');
    expect(s.rev).toBe(s.savedRev);
    expect(s.doc.nodes.filter((n) => n.id.startsWith('cache'))).toHaveLength(2);
  });
});
