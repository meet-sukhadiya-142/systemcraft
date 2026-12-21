import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, signedInRoutes } from '../../test/api';
import { createFakeServer, type FakeServer } from '../../test/fakeServer';
import { renderApp } from '../../test/render';
import { edit, getProjectState, resetProjectStore } from '../store/projectStore';
import { setAutosaveEnabled } from '../store/sync';

// E2-D1-02 integration: the editor opens the project into the store, and leaving runs the leave sequence (freeze,
// drain, then navigate), so an edit made just before leaving is saved first (DEV-2 §3 step 8).

let server: FakeServer;

beforeEach(() => {
  resetProjectStore();
  setAutosaveEnabled(false);
  server = createFakeServer();
  const { fetchMock: shell } = mockFetch(signedInRoutes());
  const project = /^\/api\/(projects\/prj_[a-z2-7]+(\/.*)?|versions\/.*)$/;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    project.test(new URL(String(input), 'http://localhost').pathname)
      ? server.fetch(input, init)
      : shell(input, init),
  );
});

afterEach(() => setAutosaveEnabled(true));

describe('ProjectPage', () => {
  it('opens the head into the editor and drains an unsaved edit before leaving', async () => {
    const { router } = renderApp(`/p/${server.projectId}`);
    expect(await screen.findByRole('heading', { name: 'Fake project' })).toBeTruthy();
    expect(screen.getByTestId('save-badge').getAttribute('data-badge')).toBe('verified');

    act(() => {
      edit((doc) => {
        const app = doc.nodesById.app;
        if (app) app.config.replicas = 7;
      });
    });
    expect(screen.getByTestId('save-badge').getAttribute('data-badge')).toBe('unsaved');

    fireEvent.click(screen.getByRole('link', { name: 'All projects' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(server.head.doc.nodes.find((node) => node.id === 'app')?.config.replicas).toBe(7);
    await waitFor(() => expect(getProjectState().sync.projectId).toBeNull());
  });
});
