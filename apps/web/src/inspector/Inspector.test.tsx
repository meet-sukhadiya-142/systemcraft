import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockFetch, signedInRoutes } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { loadDoc, state } from '../../test/store';
import { indexCatalog } from '../canvas/connect';
import { addNode, connectNodes } from '../canvas/operations';
import { fixtures } from '../../test/api';
import { setSelection } from '../store/projectStore';
import { setAutosaveEnabled } from '../store/sync';
import { toDoc } from '../store/toDoc';
import { undo } from '../store/undo';
import { Inspector } from './Inspector';

// E2-D1-05: the inspector by selection, the schema-generated form with inline Zod errors, TierSelect, labels through
// sanitiseLabel(), the edge panel with Reverse in one undo step, and the D2–D3 placeholders.

beforeEach(() => {
  setAutosaveEnabled(false);
  mockFetch(signedInRoutes());
  loadDoc();
});

afterEach(() => setAutosaveEnabled(true));

function select(nodeIds: string[], edgeIds: string[] = []) {
  act(() => setSelection({ nodeIds, edgeIds }));
}

function commitNumber(label: RegExp | string, value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('Inspector', () => {
  it('switches between Overview, Node and Edge by selection', async () => {
    renderWithProviders(<Inspector />);
    expect(await screen.findByLabelText('Overview')).toBeTruthy();
    expect(screen.getByText('6 components · 6 connections')).toBeTruthy();
    expect(screen.getByText('$1,500.00')).toBeTruthy();
    select(['db']);
    expect(await screen.findByLabelText('Component PostgreSQL')).toBeTruthy();
    select([], ['app__db']);
    expect(await screen.findByLabelText('Connection app__db')).toBeTruthy();
    select(['db', 'cache'], ['app__db']);
    expect(await screen.findByText('2 components and 1 connections selected')).toBeTruthy();
  });

  it('edits replicas, tier and hit ratio in the doc, and shows the D2–D3 placeholders', async () => {
    renderWithProviders(<Inspector />);
    select(['app']);
    await screen.findByLabelText('Component App tier');
    commitNumber('Replicas', '8');
    expect(state().doc.nodesById.app?.config.replicas).toBe(8);
    fireEvent.change(screen.getByLabelText('Tier'), { target: { value: 'compute.large' } });
    expect(state().doc.nodesById.app?.tier).toBe('compute.large');
    for (const section of ['Load', 'Latency', 'Cost']) {
      expect(screen.getByRole('region', { name: section }).textContent).toContain('Shown once');
    }

    select(['cache']);
    await screen.findByLabelText('Component Redis');
    commitNumber('Hit ratio', '0.6');
    expect(state().doc.nodesById.cache?.config.hitRatio).toBe(0.6);
    expect(state().sync.clientRev).toBe(3);
  });

  it('shows an inline E_CONFIG_RANGE error and still stores the value', async () => {
    renderWithProviders(<Inspector />);
    select(['cache']);
    await screen.findByLabelText('Component Redis');
    commitNumber('Hit ratio', '1.5');
    expect(state().doc.nodesById.cache?.config.hitRatio).toBe(1.5);
    const input = screen.getByLabelText('Hit ratio');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const errorId = input.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(errorId)?.textContent).toMatch(/^E_CONFIG_RANGE · /);

    fireEvent.click(screen.getByLabelText('Read from replica'));
    expect(state().doc.nodesById.cache?.config.readFromReplica).toBe(true);
    fireEvent.change(screen.getByLabelText('Write policy'), { target: { value: 'write-through' } });
    expect(state().doc.nodesById.cache?.config.writePolicy).toBe('write-through');
  });

  it('passes labels through sanitiseLabel() and never stores a blank one', async () => {
    renderWithProviders(<Inspector />);
    select(['db']);
    await screen.findByLabelText('Component PostgreSQL');
    const label = screen.getByLabelText('Label');
    fireEvent.change(label, { target: { value: '  Orders\u0007   DB ' } });
    fireEvent.blur(label);
    expect(state().doc.nodesById.db?.label).toBe('Orders DB');

    const renamed = screen.getByLabelText('Label');
    fireEvent.change(renamed, { target: { value: ' \u0007 ' } });
    fireEvent.blur(renamed);
    expect(state().doc.nodesById.db?.label).toBe('Orders DB');
    expect(screen.getByText(/^E_VALIDATION · /)).toBeTruthy();
    fireEvent.change(renamed, { target: { value: 'x'.repeat(61) } });
    fireEvent.blur(renamed);
    expect(screen.getByText(/^E_TEXT_LIMIT · /)).toBeTruthy();
  });

  it('reverses an edge into a new edgeId(target, source) in one undo step, and deletes it', async () => {
    renderWithProviders(<Inspector />);
    const before = structuredClone(toDoc(state().doc));
    select([], ['app__db']);
    const panel = await screen.findByLabelText('Connection app__db');
    fireEvent.click(within(panel).getByRole('button', { name: 'Reverse' }));
    expect(state().doc.edgeOrder).toEqual([
      'client__gw',
      'gw__lb',
      'lb__app',
      'app__cache',
      'cache__db',
      'db__app',
    ]);
    expect(state().doc.edgesById.db__app).toMatchObject({
      source: 'db',
      target: 'app',
      carries: 'writes',
    });
    expect(state().doc.edgesById.app__db).toBeUndefined();
    expect(state().selection.edgeIds).toEqual(['db__app']);
    expect(state().sync.clientRev).toBe(1);
    await act(() => undo());
    expect(toDoc(state().doc)).toEqual(before);

    select([], ['cache__db']);
    fireEvent.click(
      within(await screen.findByLabelText('Connection cache__db')).getByRole('button', {
        name: 'Delete connection',
      }),
    );
    expect(state().doc.edgeOrder).not.toContain('cache__db');
  });

  it('flags a mode the edge rule does not allow (E_EDGE_PAIR) and out-of-range edge fields, storing both', async () => {
    const catalog = indexCatalog(fixtures.catalog);
    renderWithProviders(<Inspector />);
    const queue = addNode(catalog, 'queue.sqs');
    expect(queue).toBe('queue');
    const plan = connectNodes(catalog, 'gw', 'queue');
    expect(plan).toMatchObject({ ok: true, edge: { id: 'gw__queue', mode: 'async' } });
    const panel = await screen.findByLabelText('Connection gw__queue');
    fireEvent.change(within(panel).getByLabelText('Mode'), { target: { value: 'sync' } });
    expect(state().doc.edgesById.gw__queue?.mode).toBe('sync');
    expect(within(panel).getByText(/^E_EDGE_PAIR · /)).toBeTruthy();

    commitNumber('Calls per request', '0');
    expect(state().doc.edgesById.gw__queue?.callsPerRequest).toBe(0);
    expect(screen.getByText(/^E_CONFIG_RANGE · calls per request/)).toBeTruthy();
    commitNumber('Max retries', '11');
    expect(state().doc.edgesById.gw__queue?.retry).toEqual({ maxRetries: 11, failureRate: 0 });
    expect(screen.getByText(/^E_CONFIG_RANGE · retries/)).toBeTruthy();
  });
});
