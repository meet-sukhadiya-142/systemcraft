import type { Me } from '@systemcraft/domain';
import meUser from '@systemcraft/domain/fixtures/api/me.user.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import { DeleteWorkspaceSection } from './DeleteWorkspace';

// ADM-04 (D-51): only an owner sees "Delete workspace"; the default workspace cannot be deleted; the dialog warns
// that the projects are removed and deletes only after the exact name is typed.

const BASE = meUser as Me;
const TEAM = {
  ...BASE.activeWorkspace,
  workspaceId: 'wsp_teamalpha234567a',
  name: 'Team Alpha',
  isDefault: false,
};
const DEFAULT = { ...BASE.activeWorkspace, isDefault: true };
const meIn = (active: Me['activeWorkspace']): Me => ({
  ...BASE,
  activeWorkspace: active,
  workspaces: [DEFAULT, TEAM],
});

let calls: { method: string; path: string; body: unknown }[] = [];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({
      method,
      path,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const json =
      method === 'DELETE'
        ? { status: 'deleting', purgeAfter: '2027-01-25T10:00:00.000Z' }
        : path === '/api/me'
          ? meIn(DEFAULT)
          : path.startsWith('/api/projects')
            ? {
                projects: [
                  { projectId: 'prj_a', name: 'A' },
                  { projectId: 'prj_b', name: 'B' },
                ],
                next: null,
              }
            : {};
    return new Response(JSON.stringify(json), {
      status: method === 'DELETE' ? 202 : 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

function Where() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function mount(me: Me) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.me, me);
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/settings/workspace']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <DeleteWorkspaceSection me={me} />
                  <Where />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('ADM-04 · delete a workspace (D-51)', () => {
  it('an owner deletes a workspace only after reading the warning and typing its exact name', async () => {
    mount(meIn(TEAM));
    await userEvent.click(screen.getByRole('button', { name: 'Delete workspace' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('All 2 projects in this workspace will be removed');
    expect(dialog).toHaveTextContent('Every member loses access at once');
    const confirm = screen.getAllByRole('button', { name: 'Delete workspace' }).at(-1)!;
    expect(confirm).toBeDisabled();
    const field = screen.getByLabelText(/Type Team Alpha to confirm/);
    await userEvent.type(field, 'Team alpha');
    expect(confirm).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, 'Team Alpha');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'DELETE',
        path: '/api/workspaces/wsp_teamalpha234567a',
        body: { confirmName: 'Team Alpha' },
      }),
    );
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
  });

  it('the default workspace shows why it cannot be deleted, and its button is disabled', () => {
    mount(meIn(DEFAULT));
    expect(
      screen.getByText(/This is your default workspace, created when you signed up/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete workspace' })).toBeDisabled();
  });

  it.each(['admin', 'editor', 'viewer'] as const)('an %s does not see the Danger zone', (role) => {
    mount(meIn({ ...TEAM, role }));
    expect(screen.queryByRole('heading', { name: 'Danger zone' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete workspace' })).toBeNull();
  });
});
