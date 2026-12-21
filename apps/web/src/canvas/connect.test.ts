import cases from '@systemcraft/catalog/fixtures/edge-rule-cases.json' with { type: 'json' };
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtures } from '../../test/api';
import { emptyDoc, loadDoc, state } from '../../test/store';
import { setPreviewSubmitter } from '../store/preview';
import { setAutosaveEnabled } from '../store/sync';
import { toDoc } from '../store/toDoc';
import { undo } from '../store/undo';
import { edgeIssues, indexCatalog, planConnection } from './connect';
import { addNode, connectNodes, deleteElements, moveNodes, setEdgeMode } from './operations';

// E2-D1-03: connect with resolveEdgeRule defaults and edgeId(); E_EDGE_PAIR on the edge; self-connections rejected;
// a node delete takes its edges in one undo step; position-only changes never reach the preview worker.

const catalog = indexCatalog(fixtures.catalog);

beforeEach(() => {
  setAutosaveEnabled(false);
  loadDoc(emptyDoc());
});

afterEach(() => {
  setPreviewSubmitter(null);
  setAutosaveEnabled(true);
});

function place(variantId: string): string {
  const id = addNode(catalog, variantId);
  if (id === null) throw new Error(`cannot add ${variantId}`);
  return id;
}

describe('connecting on the canvas', () => {
  it.each(cases)(
    'agrees with the shared edge-rule table: $case',
    ({ source, target, mode, ok }) => {
      const from = place(source);
      const to = place(target);
      const plan = connectNodes(catalog, from, to);
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.edge).toMatchObject({
        id: `${from}__${to}`,
        source: from,
        target: to,
        carries: 'auto',
      });
      setEdgeMode([plan.edge.id], mode as 'sync' | 'async');
      const edge = state().doc.edgesById[plan.edge.id];
      if (edge === undefined) throw new Error('edge missing');
      const issues = edgeIssues(edge, state().doc, catalog);
      expect(issues.map((issue) => issue.code)).toEqual(ok ? [] : ['E_EDGE_PAIR']);
    },
  );

  it('takes the rule default: sync into compute, async into a queue', () => {
    const lb = place('loadBalancer.alb');
    const app = place('compute.fargate');
    const queue = place('queue.sqs');
    expect(planConnection(state().doc, catalog, lb, app)).toMatchObject({
      ok: true,
      edge: { mode: 'sync' },
    });
    expect(planConnection(state().doc, catalog, app, queue)).toMatchObject({
      ok: true,
      edge: { mode: 'async' },
    });
  });

  it('still connects a pair with no rule, as sync, and shows E_EDGE_PAIR on the edge', () => {
    const client = place('client.web');
    const db = place('rdbms.postgres');
    const plan = connectNodes(catalog, client, db);
    expect(plan).toMatchObject({ ok: true, edge: { id: 'client__db', mode: 'sync' } });
    const edge = state().doc.edgesById.client__db;
    expect(edge && edgeIssues(edge, state().doc, catalog)).toEqual([
      expect.objectContaining({ code: 'E_EDGE_PAIR' }),
    ]);
  });

  it('builds IDs only with edgeId(): client__gw, then client__gw_2', () => {
    const client = place('client.web');
    const gw = place('apiGateway.http');
    expect(connectNodes(catalog, client, gw)).toMatchObject({
      ok: true,
      edge: { id: 'client__gw' },
    });
    expect(connectNodes(catalog, client, gw)).toMatchObject({
      ok: true,
      edge: { id: 'client__gw_2' },
    });
    expect(state().doc.edgeOrder).toEqual(['client__gw', 'client__gw_2']);
  });

  it('rejects a self-connection without changing the document', () => {
    const app = place('compute.fargate');
    const before = state().sync.clientRev;
    expect(connectNodes(catalog, app, app)).toMatchObject({ ok: false, reason: 'self' });
    expect(state().doc.edgeOrder).toEqual([]);
    expect(state().sync.clientRev).toBe(before);
  });
});

describe('canvas edits', () => {
  it('places nodes with the variant defaults, default tier and readable slugs', () => {
    const ids = ['apiGateway.http', 'loadBalancer.alb', 'compute.fargate', 'rdbms.postgres'].map(
      place,
    );
    expect(ids).toEqual(['gw', 'lb', 'app', 'db']);
    const db = state().doc.nodesById.db;
    const variant = catalog.variants.get('rdbms.postgres');
    expect(db).toMatchObject({
      type: 'rdbms',
      variant: 'rdbms.postgres',
      tier: variant?.defaultTier,
    });
    expect(db?.config).toEqual(variant?.defaults);
    expect(place('compute.fargate')).toBe('app2');
  });

  it('deletes a node with its edges in one undo step', async () => {
    loadDoc();
    const before = structuredClone(toDoc(state().doc));
    deleteElements(['cache'], []);
    const doc = toDoc(state().doc);
    expect(doc.nodes.map((node) => node.id)).not.toContain('cache');
    expect(doc.edges.map((edge) => edge.id)).toEqual([
      'client__gw',
      'gw__lb',
      'lb__app',
      'app__db',
    ]);
    expect(state().sync.clientRev).toBe(1);
    await undo();
    expect(toDoc(state().doc)).toEqual(before);
  });

  it.todo('E2-D1-03: L tidies the layout deterministically with elkjs (canvas/tidy.ts)');

  it('never sends a position-only change to the preview worker', () => {
    loadDoc();
    const submit = vi.fn();
    setPreviewSubmitter(submit);
    expect(moveNodes({ db: { x: 640, y: 320 } })).toBe(true);
    expect(state().doc.layout.db).toEqual({ x: 640, y: 320 });
    expect(submit).not.toHaveBeenCalled();
    setEdgeMode(['app__db'], 'async');
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
