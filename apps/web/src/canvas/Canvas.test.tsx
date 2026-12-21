import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockFetch, signedInRoutes } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { emptyDoc, loadDoc, state } from '../../test/store';
import { setAutosaveEnabled } from '../store/sync';
import { Canvas } from './Canvas';
import { PALETTE_DRAG_TYPE } from './dnd';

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
});
