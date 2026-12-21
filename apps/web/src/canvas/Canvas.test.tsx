import type { Issue, VersionDetail } from '@systemcraft/domain';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixtures, mockFetch, signedInRoutes } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { emptyDoc, loadDoc, state } from '../../test/store';
import { resetProjectStore } from '../store/projectStore';
import { openProject, setAutosaveEnabled } from '../store/sync';
import { Canvas } from './Canvas';
import { PALETTE_DRAG_TYPE } from './dnd';
import { moveNodes } from './operations';

// E2-D1-03: the canvas renders the store's doc, drops palette variants and deletes with the keyboard in one step.

beforeEach(() => {
  setAutosaveEnabled(false);
  mockFetch(signedInRoutes());
});

afterEach(() => setAutosaveEnabled(true));

describe('Canvas', () => {
  it('renders every node of the doc with its accessible name and summary', async () => {
    loadDoc();
    renderWithProviders(<Canvas />);
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(6));
    const db = screen.getByTestId('rf__node-db');
    await waitFor(() =>
      expect(db.getAttribute('aria-label')).toBe('PostgreSQL, RDS PostgreSQL, not evaluated'),
    );
    expect(db.textContent).toContain('sql.small');
    const app = screen.getByTestId('rf__node-app');
    expect(app.getAttribute('aria-label')).toBe(
      'App tier, ECS Fargate service, 6 instances, not evaluated',
    );
  });

  it('adds a node where a palette item is dropped', async () => {
    loadDoc(emptyDoc());
    renderWithProviders(<Canvas />);
    const canvas = await screen.findByTestId('canvas');
    await waitFor(() => expect(document.querySelector('.react-flow__renderer')).not.toBeNull());
    // The catalog query must have loaded before a drop can resolve the variant.
    await waitFor(() => {
      fireEvent.drop(canvas, {
        dataTransfer: { types: [PALETTE_DRAG_TYPE], getData: () => 'rdbms.postgres' },
        clientX: 300,
        clientY: 200,
      });
      expect(state().doc.nodeOrder).toEqual(['db']);
    });
    expect(state().selection.nodeIds).toEqual(['db']);
    await waitFor(() => expect(screen.getByTestId('rf__node-db')).toBeTruthy());
  });

  it('deletes the selection with the Delete key, edges included, as one edit', async () => {
    loadDoc();
    renderWithProviders(<Canvas />);
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(6));
    act(() => state().selection.nodeIds.push('lb'));
    act(() => {
      fireEvent.keyDown(window, { key: 'Delete' });
    });
    expect(state().doc.nodeOrder).toEqual(['client', 'gw', 'app', 'cache', 'db']);
    expect(state().doc.edgeOrder).toEqual(['client__gw', 'app__cache', 'cache__db', 'app__db']);
    expect(state().sync.clientRev).toBe(1);
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(5));
  });

  it('tidies with the Tidy layout control and with L, each as one layout edit', async () => {
    loadDoc();
    renderWithProviders(<Canvas />);
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(6));
    const before = state().doc.layout;
    fireEvent.click(screen.getByRole('button', { name: 'Tidy layout' }));
    await waitFor(() => expect(state().sync.clientRev).toBe(1));
    const tidy = state().doc.layout;
    expect(tidy).not.toEqual(before);
    expect(tidy.client?.x).toBeLessThan(tidy.gw?.x ?? 0);

    act(() => {
      moveNodes({ db: { x: 5, y: 5 } });
    });
    expect(state().sync.clientRev).toBe(2);
    act(() => {
      fireEvent.keyDown(window, { key: 'l' });
    });
    await waitFor(() => expect(state().sync.clientRev).toBe(3));
    expect(state().doc.layout).toEqual(tidy);
  });

  it('badges a node with its own issues from the last saved version, icon and text, hidden when none', async () => {
    const issues: Issue[] = [
      {
        code: 'E_CACHE_NO_BACKING',
        severity: 'error',
        ruleId: 'V7',
        nodeId: 'cache',
        message: 'Cache has no backing store',
      },
      {
        code: 'W_UNREACHABLE',
        severity: 'warning',
        ruleId: 'V5',
        nodeId: 'cache',
        message: 'Idle but costed',
      },
      {
        code: 'E_EDGE_PAIR',
        severity: 'error',
        ruleId: 'V3',
        edgeId: 'app__db',
        message: 'Pair not allowed',
      },
    ];
    const head: VersionDetail = { ...fixtures.versionDetail, issues };
    mockFetch({
      ...signedInRoutes(),
      'GET /api/projects/:id': { body: fixtures.getProject },
      'GET /api/versions/:vid': { body: head },
    });
    resetProjectStore();
    await openProject(fixtures.getProject.project.projectId);
    expect(state().sync.issues).toEqual(issues);
    renderWithProviders(<Canvas />);
    const cache = await screen.findByTestId('rf__node-cache');
    const badge = await within(cache).findByRole('img', {
      name: '2 issues from the last save: 1 error, 1 warning',
    });
    expect(badge.textContent).toBe('2 issues');
    expect(badge.querySelector('svg')).not.toBeNull();
    expect(badge.getAttribute('title')).toBe(
      'E_CACHE_NO_BACKING: Cache has no backing store\nW_UNREACHABLE: Idle but costed',
    );
    await waitFor(() =>
      expect(cache.getAttribute('aria-label')).toBe(
        'Redis, ElastiCache for Redis, 2 issues, not evaluated',
      ),
    );
    // Issues that name only an edge stay on the edge; nodes without issues show no badge.
    for (const id of ['db', 'app', 'client']) {
      expect(
        within(screen.getByTestId(`rf__node-${id}`)).queryByTestId('findings-badge'),
      ).toBeNull();
    }
  });
});
