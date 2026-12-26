import type { AiProviderState, Me } from '@systemcraft/domain';
import ownerNone from '@systemcraft/domain/fixtures/api/ai-provider-state.owner-none.json' with { type: 'json' };
import ownerOpenai from '@systemcraft/domain/fixtures/api/ai-provider-state.owner-openai.json' with { type: 'json' };
import saved from '@systemcraft/domain/fixtures/api/provider-key-result.saved.json' with { type: 'json' };
import meUser from '@systemcraft/domain/fixtures/api/me.user.json' with { type: 'json' };
import meta from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import { Overview } from './Overview';

// KEY-04 (D-50) against the KEY-01 fixtures: the home page's AI card sends owners to their key.

const ME = meUser as Me;
const WS = ME.activeWorkspace.workspaceId;
const BASE = `/api/workspaces/${WS}/ai-provider`;

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, (body: unknown) => { status: number; json?: unknown }> = {};

beforeEach(() => {
  calls = [];
  routes = {};
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path.split('?')[0]}`];
    const answer = handler
      ? handler(body)
      : { status: 404, json: { code: 'E_NOT_FOUND', message: 'No route', details: [] } };
    return new Response(answer.json === undefined ? null : JSON.stringify(answer.json), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

/** `state` null: the workspace AI state request fails. */
function mount(ui: ReactNode, state: AiProviderState | null) {
  routes[`GET ${BASE}`] = () =>
    state
      ? { status: 200, json: state }
      : { status: 500, json: { code: 'E_INTERNAL', message: 'boom', details: [] } };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.me, ME);
  client.setQueryData(keys.meta, meta);
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter>
          <Routes>
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

/** The provider's card; throws until it has rendered, so `waitFor` can wait for it. */
describe('KEY-04 · AI card on the home page', () => {
  it('sends an owner to Workspace settings to set up a key', async () => {
    mount(<Overview />, ownerNone as AiProviderState);
    const link = await screen.findByRole('link', { name: /Set up your AI key/ });
    expect(link).toHaveAttribute('href', '/settings/workspace#ai-provider');
    expect(screen.getByRole('button', { name: /Test connection/ })).toBeInTheDocument();
  });

  it('shows the workspace’s own key and tests it from the home page', async () => {
    routes[`POST ${BASE}/keys/openai/check`] = () => ({ status: 200, json: saved });
    mount(<Overview />, ownerOpenai as AiProviderState);
    expect(await screen.findByText('Your key')).toBeInTheDocument();
    expect(screen.getByText(/••••9xQz/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Manage AI key/ })).toHaveAttribute(
      'href',
      '/settings/workspace#ai-provider',
    );
    await userEvent.click(screen.getByRole('button', { name: /Test connection/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        path: `${BASE}/keys/openai/check`,
        body: undefined,
      }),
    );
  });
});

describe('KEY-04 · AI card when the workspace AI state cannot be read', () => {
  it('falls back to the platform AI instead of loading forever', async () => {
    mount(<Overview />, null);
    expect(
      await screen.findByText('Recorded answers; no model is called and nothing is charged.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Your key')).toBeNull();
    // Without the state the caller's rights are unknown, so no "Set up your AI key" link is offered.
    expect(screen.queryByRole('link', { name: /Set up your AI key/ })).toBeNull();
  });
});
