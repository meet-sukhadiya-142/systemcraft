import {
  type ArchitectureDoc,
  type CatalogResponse,
  MAX_EDGES,
  MAX_NODES,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { bundles } from '@/workers/testing';
import { addVariant } from './actions';
import { checkEdge, indexCatalog } from './catalog';
import { plural } from '@/shared/format';
import { connectNodes, deleteSelection, duplicateSelection, setSelectedEdgeMode } from './commands';
import { useEditor } from './store';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn() }) }));

const catalog = indexCatalog({
  ...bundles.catalog,
  variants: bundles.catalog.variants.map((v) => ({ ...v, selectable: true })),
  palettePrices: [],
} as unknown as CatalogResponse);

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

it('SCN-11: applying an option is one undo step and keeps the name, workload and targets', () => {
  load(false);
  const before = useEditor.getState().doc;
  const option = JSON.parse(JSON.stringify(before)) as ArchitectureDoc;
  option.nodes = option.nodes.filter((n) => n.id !== 'cache');
  option.name = 'Changed';
  option.workload.rps = 3000;
  useEditor.getState().select({ nodes: ['db', 'cache'] });
  useEditor.getState().applyDoc(option);
  const { doc, selection } = useEditor.getState();
  expect(doc.nodes.some((n) => n.id === 'cache')).toBe(false);
  expect([doc.name, doc.workload, doc.constraints]).toEqual([
    before.name,
    before.workload,
    before.constraints,
  ]);
  expect(selection.nodes).toEqual(['db']);
  useEditor.temporal.getState().undo();
  expect(useEditor.getState().doc).toEqual(before);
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
    setSelectedEdgeMode(before.edges[0]!.mode === 'sync' ? 'async' : 'sync', catalog);
    expect(useEditor.getState().doc).toBe(before);
    expect(toast).not.toHaveBeenCalled();
  });
});

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('EDT-01: the name of a duplicate', () => {
  beforeEach(() => vi.mocked(toast).mockClear());

  it('cuts a 60-character name ending in an emoji by whole characters and keeps " copy"', () => {
    load(false);
    useEditor.getState().renameNode('lb', `${'a'.repeat(59)}😀`);
    useEditor.getState().select({ nodes: ['lb'] });
    duplicateSelection();
    const { doc, selection } = useEditor.getState();
    const label = doc.nodes.find((n) => n.id === selection.nodes[0])!.label;
    expect(label).toBe(`${'a'.repeat(55)} copy`);
    expect(LONE_SURROGATE.test(label)).toBe(false);
  });

  it('keeps an emoji whole when the name and " copy" fit in 60 characters', () => {
    load(false);
    const name = `${'b'.repeat(54)}😀`;
    useEditor.getState().renameNode('lb', name);
    useEditor.getState().select({ nodes: ['lb'] });
    duplicateSelection();
    const { doc, selection } = useEditor.getState();
    const label = doc.nodes.find((n) => n.id === selection.nodes[0])!.label;
    expect(label).toBe(`${name} copy`);
    expect([...label]).toHaveLength(60);
  });
});

/** Loads I1 padded with copies of its client up to `nodes` components. */
const loadWith = (nodes: number, edges = 0) => {
  load(false);
  const doc = structuredClone(useEditor.getState().doc);
  const client = doc.nodes.find((n) => n.id === 'client')!;
  for (let i = doc.nodes.length; i < nodes; i += 1) {
    doc.nodes.push({ ...structuredClone(client), id: `pad-${i}` });
    doc.layout[`pad-${i}`] = { x: i * 300, y: 2000 };
  }
  for (let i = doc.edges.length; i < edges; i += 1) {
    doc.edges.push({
      id: `pad-edge-${i}`,
      source: 'client',
      target: 'gw',
      mode: 'sync',
      carries: 'auto',
    });
  }
  useEditor.getState().replaceDoc(doc);
};

describe('EDT-05: the 100-component and 300-connection limits', () => {
  beforeEach(() => {
    vi.mocked(toast).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  it('a duplicate that would pass 100 components changes nothing and says why', () => {
    loadWith(98);
    const before = useEditor.getState().doc;
    useEditor.getState().select({ nodes: ['db', 'cache', 'lb'] });
    duplicateSelection();
    expect(useEditor.getState().doc).toBe(before);
    expect(vi.mocked(toast.error).mock.calls[0]![0]).toBe(
      `A design can have at most ${MAX_NODES} components`,
    );
  });

  it('a duplicate up to exactly 100 components goes through', () => {
    loadWith(98);
    useEditor.getState().select({ nodes: ['db', 'cache'] });
    duplicateSelection();
    expect(useEditor.getState().doc.nodes).toHaveLength(MAX_NODES);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a duplicate whose copied connections would pass 300 changes nothing', () => {
    loadWith(6, MAX_EDGES);
    const before = useEditor.getState().doc;
    useEditor.getState().select({ nodes: ['client', 'gw'] });
    duplicateSelection();
    expect(useEditor.getState().doc).toBe(before);
    expect(vi.mocked(toast.error).mock.calls[0]![0]).toBe(
      `A design can have at most ${MAX_EDGES} connections`,
    );
  });

  it('adding a component from the palette, search or a drop is refused at 100', () => {
    loadWith(MAX_NODES);
    const before = useEditor.getState().doc;
    expect(addVariant(catalog, 'cache.redis', { x: 0, y: 0 })).toBeNull();
    expect(useEditor.getState().doc).toBe(before);
    expect(toast.error).toHaveBeenCalledOnce();
    // The store refuses too, whoever calls it.
    const cache = before.nodes.find((n) => n.id === 'cache')!;
    expect(useEditor.getState().addNode({ ...cache, family: 'cache' }, { x: 0, y: 0 })).toBe('');
    expect(useEditor.getState().doc).toBe(before);
  });

  it('a new connection is refused at 300', () => {
    loadWith(6, MAX_EDGES);
    const before = useEditor.getState().doc;
    connectNodes(catalog, 'db', 'cache');
    expect(useEditor.getState().doc).toBe(before);
    expect(vi.mocked(toast.error).mock.calls[0]![0]).toBe(
      `A design can have at most ${MAX_EDGES} connections`,
    );
  });
});

describe('EDT-06: S and A follow the connection rules', () => {
  beforeEach(() => {
    vi.mocked(toast).mockClear();
    vi.mocked(toast.warning).mockClear();
  });

  it('A skips a connection that allows only sync and says why', () => {
    load(false);
    const before = useEditor.getState().doc;
    useEditor.getState().select({ edges: ['client__gw'] });
    setSelectedEdgeMode('async', catalog);
    expect(useEditor.getState().doc).toBe(before);
    expect(toast).not.toHaveBeenCalled();
    expect(vi.mocked(toast.warning).mock.calls[0]![0]).toBe(
      'Web clients → API Gateway allows only sync',
    );
  });

  it('changes the allowed ones in one undo step and counts the skipped ones', () => {
    load(false);
    const { doc } = useEditor.getState();
    const byId = (id: string) => doc.nodes.find((n) => n.id === id);
    const allows = (e: ArchitectureDoc['edges'][number]) => {
      const modes = checkEdge(catalog, byId(e.source), byId(e.target)).allowedModes;
      return modes.length === 0 || modes.includes('async');
    };
    const changing = doc.edges.filter((e) => e.mode !== 'async' && allows(e));
    const skipped = doc.edges.filter((e) => e.mode !== 'async' && !allows(e));
    expect([changing.length > 0, skipped.length > 0]).toEqual([true, true]);
    useEditor.getState().select({ edges: doc.edges.map((e) => e.id) });
    setSelectedEdgeMode('async', catalog);
    const after = useEditor.getState().doc;
    for (const e of changing) expect(after.edges.find((x) => x.id === e.id)!.mode).toBe('async');
    for (const e of skipped) expect(after.edges.find((x) => x.id === e.id)!.mode).toBe('sync');
    const [message, options] = vi.mocked(toast).mock.calls[0]! as [string, { description: string }];
    expect(message).toBe(`${plural(changing.length, 'connection')} set to async`);
    expect(options.description).toBe(
      `${plural(skipped.length, 'connection')} skipped: only sync is allowed there.`,
    );
    useEditor.temporal.getState().undo();
    expect(useEditor.getState().doc).toEqual(doc);
  });
});
