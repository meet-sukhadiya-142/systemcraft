import type { ArchitectureDoc, VersionDetail } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/shared/api/client';
import { fetchVersion } from '@/shared/api/queries';
import { useEditor } from '../model/store';
import { flush, recheckOutdated, resetAutosave } from './autosave';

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

describe('EDT-07 · a version last checked by an older engine', () => {
  const load = (inputHash = 'in-old') =>
    useEditor.getState().load({
      projectId: 'prj_test',
      userId: 'usr_test',
      readOnly: false,
      versionId: 'ver_base',
      doc: i1Doc(),
      inputOrigins: {},
      state: 'verified',
      hashes: { inputHash, resultHash: 'out-old' },
      at: '2026-12-23T00:00:00.000Z',
    });
  beforeEach(() => {
    resetAutosave();
    vi.mocked(api).mockReset();
  });

  it('is run again, and its new hashes can match the browser', async () => {
    load();
    vi.mocked(api).mockResolvedValueOnce({ inputHash: 'in-new', resultHash: 'out-new' });
    await recheckOutdated('in-new');
    expect(posts()).toEqual([
      ['POST', '/api/engine/runs', { projectId: 'prj_test', versionId: 'ver_base' }],
    ]);
    expect(useEditor.getState()).toMatchObject({
      serverState: 'verified',
      serverHashes: { inputHash: 'in-new', resultHash: 'out-new' },
    });
  });

  it('is asked for once, also when the server still disagrees', async () => {
    load();
    vi.mocked(api).mockResolvedValue({ inputHash: 'in-other', resultHash: 'out-other' });
    await recheckOutdated('in-new');
    await recheckOutdated('in-new');
    expect(posts()).toHaveLength(1);
    expect(useEditor.getState().recheckedVersionId).toBe('ver_base');
  });

  it('can be verified by hand when the run fails', async () => {
    load();
    vi.mocked(api).mockRejectedValueOnce(new ApiError(0, 'E_NETWORK', 'Cannot reach the server.'));
    await recheckOutdated('in-new');
    expect(useEditor.getState()).toMatchObject({ serverState: 'pending', verifying: false });
  });

  it.each<[string, () => void]>([
    ['the hashes agree', () => load('in-new')],
    [
      'there are unsaved edits',
      () => {
        load();
        addCache();
        useEditor.getState().patchSync({ serverHashes: { inputHash: 'in-old', resultHash: 'o' } });
      },
    ],
    [
      'the design is view only',
      () => {
        load();
        useEditor.setState({ readOnly: true });
      },
    ],
  ])('is left alone when %s', async (_name, arrange) => {
    arrange();
    await recheckOutdated('in-new');
    expect(posts()).toEqual([]);
  });
});

describe('EDT-05 · a design over the size limit', () => {
  beforeEach(() => {
    resetAutosave();
    vi.mocked(api).mockReset();
  });

  it('says which limit the failed save broke instead of "The request body is invalid"', async () => {
    addCache();
    vi.mocked(api).mockRejectedValueOnce(
      new ApiError(413, 'E_GRAPH_TOO_LARGE', 'The request body is invalid.', [
        { field: '/doc/nodes', message: 'At most 100 nodes' },
      ]),
    );
    await flush();
    expect(useEditor.getState().saveError).toBe(
      'A design can have at most 100 components. Remove some to save again.',
    );
  });

  it('names the connection limit too', async () => {
    addCache();
    vi.mocked(api).mockRejectedValueOnce(
      new ApiError(413, 'E_GRAPH_TOO_LARGE', 'The request body is invalid.', [
        { field: '/doc/edges', message: 'At most 300 edges' },
      ]),
    );
    await flush();
    expect(useEditor.getState().saveError).toBe(
      'A design can have at most 300 connections. Remove some to save again.',
    );
  });
});
