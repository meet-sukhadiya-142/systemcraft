import type { ArchitectureDoc, EdgeSpec, NodeSpec } from '@systemcraft/domain';
import { edgeId } from '@systemcraft/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeServer, type FakeServer } from '../../test/fakeServer';
import { clearSessionExpired, setUnauthenticatedHandler } from '../api/client';
import { setPolicyPort } from './policy';
import {
  beginGroup,
  edit,
  endGroup,
  getProjectState,
  resetProjectStore,
  useProjectStore,
} from './projectStore';
import {
  adoptAppliedVersion,
  leaveProject,
  openProject,
  resolveConflict,
  save,
  saveRequirement,
  setAutosaveEnabled,
  switchPricingSnapshot,
} from './sync';
import { toDoc } from './toDoc';
import { redo, undo } from './undo';

// E2-D1-02: the ID-keyed store, grouped undo, AI apply as one server step, and the DEV-2 §3 edit-cycle race.

let server: FakeServer;

beforeEach(() => {
  resetProjectStore();
  setAutosaveEnabled(false);
});

afterEach(() => {
  setPolicyPort(null);
  setUnauthenticatedHandler(null);
  clearSessionExpired();
  setAutosaveEnabled(true);
});

async function open(options: Parameters<typeof createFakeServer>[0] = {}) {
  server = createFakeServer(options);
  server.install();
  await openProject(server.projectId);
  expect(getProjectState().sync.status).toBe('ready');
}

const snapshot = (): ArchitectureDoc => structuredClone(toDoc(getProjectState().doc));
const calls = (method: string, pattern: RegExp) =>
  server.calls.filter((call) => call.method === method && pattern.test(call.path));

const queue: NodeSpec = {
  id: 'queue',
  type: 'queue',
  variant: 'queue.sqs',
  label: 'Orders queue',
  config: { batchSize: 10 },
};

function addQueue(): void {
  edit((doc) => {
    doc.nodesById.queue = queue;
    doc.nodeOrder.push('queue');
    doc.layout.queue = { x: 800, y: 200 };
  });
}

function connect(source: string, target: string): string {
  const id = edgeId(source, target, new Set(getProjectState().doc.edgeOrder));
  const edge: EdgeSpec = { id, source, target, mode: 'async', carries: 'auto' };
  edit((doc) => {
    doc.edgesById[id] = edge;
    doc.edgeOrder.push(id);
  });
  return id;
}

function setReplicas(nodeId: string, replicas: number): void {
  edit((doc) => {
    const node = doc.nodesById[nodeId];
    if (node) node.config.replicas = replicas;
  });
}

function deleteNode(nodeId: string): void {
  edit((doc) => {
    for (const id of [...doc.edgeOrder]) {
      const edge = doc.edgesById[id];
      if (edge && (edge.source === nodeId || edge.target === nodeId)) {
        delete doc.edgesById[id];
        doc.edgeOrder.splice(doc.edgeOrder.indexOf(id), 1);
      }
    }
    delete doc.nodesById[nodeId];
    doc.nodeOrder.splice(doc.nodeOrder.indexOf(nodeId), 1);
    delete doc.layout[nodeId];
  });
}

describe('undo', () => {
  it('restores the exact previous doc for add, connect, configure and delete, each as one step', async () => {
    await open();
    const steps: [string, () => void][] = [
      ['add', addQueue],
      ['connect', () => connect('app', 'queue')],
      ['configure', () => setReplicas('db', 3)],
      ['delete', () => deleteNode('cache')],
    ];
    for (const [, step] of steps) {
      const before = snapshot();
      step();
      const after = snapshot();
      expect(after).not.toEqual(before);
      await undo();
      expect(snapshot()).toEqual(before);
      await redo();
      expect(snapshot()).toEqual(after);
    }
    // Every edit, undo and redo has its own clientRev and is saved like an edit.
    const { sync } = getProjectState();
    expect(sync.clientRev).toBe(12);
    expect(sync.pending.map((entry) => entry.rev)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(sync.badge).toBe('unsaved');
  });

  it('deleting a node with its edges is one step', async () => {
    await open();
    const before = snapshot();
    deleteNode('cache');
    expect(getProjectState().doc.edgeOrder).not.toContain('app__cache');
    await undo();
    expect(snapshot()).toEqual(before);
  });

  it('clears redo after a new edit', async () => {
    await open();
    setReplicas('db', 3);
    await undo();
    expect(useProjectStore.temporal.getState().futureStates).toHaveLength(1);
    setReplicas('app', 8);
    expect(useProjectStore.temporal.getState().futureStates).toHaveLength(0);
    expect(await redo()).toBe(false);
  });

  it('makes everything between beginGroup and endGroup one step', async () => {
    await open();
    const before = snapshot();
    beginGroup('Add a queue');
    addQueue();
    connect('app', 'queue');
    setReplicas('app', 4);
    endGroup();
    expect(getProjectState().sync.clientRev).toBe(3);
    await undo();
    expect(snapshot()).toEqual(before);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });
});

describe('AI apply', () => {
  it('is one history step, undone and redone through PUT head, never a local patch', async () => {
    await open();
    setReplicas('db', 2);
    await save();
    const before = snapshot();
    const step = server.applyJob((doc) => {
      doc.nodes = doc.nodes.filter((node) => node.id !== 'gw');
      doc.edges = doc.edges.filter((edge) => edge.source !== 'gw' && edge.target !== 'gw');
    });
    await adoptAppliedVersion({ label: 'Architect applied 4 changes', ...step, sentClientRev: 1 });
    const applied = snapshot();
    expect(applied.nodes.map((node) => node.id)).not.toContain('gw');
    expect(getProjectState().historyStep?.label).toBe('Architect applied 4 changes');

    const savesBefore = calls('POST', /\/versions$/).length;
    await undo();
    expect(snapshot()).toEqual(before);
    expect(calls('PUT', /\/head$/).at(-1)?.body).toEqual({
      versionId: step.parentVersionId,
      expectedHeadVersionId: step.appliedVersionId,
    });
    await redo();
    expect(snapshot()).toEqual(applied);
    expect(calls('PUT', /\/head$/).at(-1)?.body).toEqual({
      versionId: step.appliedVersionId,
      expectedHeadVersionId: step.parentVersionId,
    });
    expect(calls('POST', /\/versions$/)).toHaveLength(savesBefore);
    expect(getProjectState().sync.clientRev).toBe(getProjectState().sync.ackedRev);
  });

  it('undo moves the requirement pointer back; the next edit is revision 5 and revision 4 stays readable', async () => {
    const setPolicy = vi.fn();
    setPolicyPort({ setPolicy, recheckPolicy: vi.fn() });
    await open({ requirementRev: 3 });
    expect(getProjectState().policy.requirementRev).toBe(3);

    const step = server.applyJob((doc) => {
      doc.name = 'Drafted';
    }, true);
    await adoptAppliedVersion({ label: 'Draft applied', ...step, sentClientRev: 0 });
    expect(getProjectState().policy.requirementRev).toBe(4);

    await undo();
    expect(calls('PUT', /\/head$/)).toHaveLength(1);
    expect(server.requirementPointer).toBe(3);
    expect(getProjectState().policy.requirementRev).toBe(3);
    expect(setPolicy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requirement: expect.objectContaining({ rev: 3 }),
        traits: ['trait_3'],
      }),
    );

    const edited = await saveRequirement({
      spec: requirementSpec(),
      traits: ['flash_sale'],
      confirmed: true,
    });
    expect(calls('PUT', /\/requirement$/)[0]?.body).toMatchObject({ expectedRev: 3 });
    expect(edited.rev).toBe(5);
    expect(getProjectState().policy.requirementRev).toBe(5);
    const revision4 = await fetch(`/api/projects/${server.projectId}/requirements/4`);
    expect(revision4.status).toBe(200);
  });
});

function requirementSpec() {
  return {
    domain: 'commerce',
    summary: 'Flash sale checkout',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  } as unknown as Parameters<typeof saveRequirement>[0]['spec'];
}

describe('edit cycle', () => {
  it('acknowledges a prefix, keeps later edits and rebases by ID on 409 (DEV-2 §3 race)', async () => {
    await open();
    for (const x of [10, 20, 30, 40]) {
      edit((doc) => {
        doc.layout.client = { x, y: 80 };
      });
    }
    await save();
    expect(getProjectState().sync.ackedRev).toBe(4);

    // 1. Edit db replicas (rev 5) and start save S1, delayed.
    setReplicas('db', 5);
    expect(getProjectState().sync.clientRev).toBe(5);
    const held = server.hold('POST', /\/versions$/);
    const s1 = save();
    // 2. Edit the cache hit ratio (rev 6) while S1 is in flight.
    edit((doc) => {
      const cache = doc.nodesById.cache;
      if (cache) cache.config.hitRatio = 0.6;
    });
    expect(getProjectState().sync.clientRev).toBe(6);
    // 3. S1 returns 201 {clientRev: 5}: rev 6 is still pending and the badge is unsaved.
    held.release();
    expect(await s1).toBe('saved');
    const afterS1 = getProjectState().sync;
    expect(afterS1.ackedRev).toBe(5);
    expect(afterS1.pending.map((entry) => entry.rev)).toEqual([6]);
    expect(afterS1.badge).toBe('unsaved');
    expect(server.calls.filter((call) => call.method === 'POST').at(-1)?.body).toMatchObject({
      clientRev: 5,
    });

    // 4. A second tab deletes cache and reorders the nodes, so the next save gets 409.
    server.commitExternal((doc) => {
      doc.nodes = doc.nodes.filter((node) => node.id !== 'cache').reverse();
      doc.edges = doc.edges.filter((edge) => edge.source !== 'cache' && edge.target !== 'cache');
      delete doc.layout.cache;
    });
    const remote = server.head.doc;
    expect(await save()).toBe('conflict');

    // 5. The rebase keeps the db change, reports a conflict for the cache edit and modifies no other node.
    const { doc, sync } = getProjectState();
    expect(doc.nodesById.db?.config.replicas).toBe(5);
    expect(doc.nodesById.cache).toBeUndefined();
    expect(sync.conflicts).toEqual([
      expect.objectContaining({
        kind: 'node',
        id: 'cache',
        message: expect.stringContaining('deleted'),
      }),
    ]);
    expect(toDoc(doc).nodes).toEqual(remote.nodes);
    expect(doc.nodeOrder).toEqual(remote.nodes.map((node) => node.id));
    expect(sync.headVersionId).toBe(server.head.versionId);
    expect(sync.pending.map((entry) => entry.rev)).toEqual([6]);

    // After "Discard mine" the next save goes on top of the new head.
    resolveConflict('cache', 'discard');
    edit((doc) => {
      const db = doc.nodesById.db;
      if (db) db.config.readReplicas = 1;
    });
    expect(await save()).toBe('saved');
    expect(server.head.doc.nodes.find((node) => node.id === 'db')?.config).toMatchObject({
      readReplicas: 1,
    });
  });

  it('"Keep mine" re-adds the node deleted elsewhere as a new edit', async () => {
    await open();
    edit((doc) => {
      const cache = doc.nodesById.cache;
      if (cache) cache.config.hitRatio = 0.6;
    });
    server.commitExternal((doc) => {
      doc.nodes = doc.nodes.filter((node) => node.id !== 'cache');
      doc.edges = doc.edges.filter((edge) => edge.source !== 'cache' && edge.target !== 'cache');
    });
    expect(await save()).toBe('conflict');
    resolveConflict('cache', 'keep');
    expect(getProjectState().doc.nodesById.cache?.config.hitRatio).toBe(0.6);
    expect(await save()).toBe('saved');
    expect(server.head.doc.nodes.map((node) => node.id)).toContain('cache');
  });

  it('ignores a late save response after another project was opened', async () => {
    await open();
    setReplicas('db', 7);
    const held = server.hold('POST', /\/versions$/);
    const late = save();
    const other = createFakeServer();
    other.install();
    await openProject('prj_aaaaaaaaaaaaaaac');
    const opened = getProjectState().sync;
    held.release();
    expect(await late).toBe('stale');
    expect(getProjectState().sync).toEqual(opened);
    expect(getProjectState().sync.clientRev).toBe(0);
  });

  it('leaving drains every pending revision, including one typed during an in-flight save', async () => {
    await open();
    setReplicas('db', 2);
    const held = server.hold('POST', /\/versions$/);
    const first = save();
    setReplicas('db', 3);
    const leaving = leaveProject();
    expect(getProjectState().sync.frozen).toBe(true);
    expect(edit((doc) => void (doc.meta.name = 'blocked'))).toBe(false);
    held.release();
    await first;
    expect(await leaving).toBe('left');
    expect(server.head.doc.nodes.find((node) => node.id === 'db')?.config.replicas).toBe(3);
  });

  it('keeps the unsaved document in memory when the session expires, then saves it after login', async () => {
    await open();
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    setReplicas('db', 9);
    const fetchMock = server.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 'E_UNAUTHENTICATED',
              message: 'Log in',
              details: [],
              nodeId: null,
              edgeId: null,
            }),
            { status: 401, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    expect(await save()).toBe('failed');
    expect(getProjectState().sync.suspended).toBe(true);
    await vi.waitFor(() => expect(handler).toHaveBeenCalled());

    clearSessionExpired();
    vi.stubGlobal('fetch', fetchMock);
    await openProject(server.projectId);
    expect(getProjectState().doc.nodesById.db?.config.replicas).toBe(9);
    await vi.waitFor(() => expect(getProjectState().sync.ackedRev).toBe(1));
    expect(server.head.doc.nodes.find((node) => node.id === 'db')?.config.replicas).toBe(9);
  });

  it('stops autosave on 422 E_BUNDLE_MISSING, keeps the edit and saves after switching the snapshot', async () => {
    await open();
    setReplicas('db', 4);
    const realFetch = server.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Response(
              JSON.stringify({
                code: 'E_BUNDLE_MISSING',
                message: 'Pricing snapshot org-chart-2026-12-18 is not in this build',
                details: [{ field: '/doc/settings/pricingSnapshotId' }],
                nodeId: null,
                edgeId: null,
              }),
              { status: 422, headers: { 'content-type': 'application/json' } },
            )
          : realFetch(input, init),
      ),
    );
    expect(await save()).toBe('failed');
    expect(getProjectState().sync).toMatchObject({ bundleMissing: true, ackedRev: 0 });
    expect(getProjectState().sync.pending.map((entry) => entry.rev)).toEqual([1]);

    vi.stubGlobal('fetch', realFetch);
    expect(switchPricingSnapshot('org-chart-2026-12-21')).toBe(true);
    expect(await save()).toBe('saved');
    expect(server.head.doc.settings.pricingSnapshotId).toBe('org-chart-2026-12-21');
    expect(server.head.doc.nodes.find((node) => node.id === 'db')?.config.replicas).toBe(4);
  });
});
