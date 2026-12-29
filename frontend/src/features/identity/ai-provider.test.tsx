import type { AiProviderState, Me } from '@systemcraft/domain';
import member from '@systemcraft/domain/fixtures/api/ai-provider-state.member.json' with { type: 'json' };
import ownerNone from '@systemcraft/domain/fixtures/api/ai-provider-state.owner-none.json' with { type: 'json' };
import ownerOpenai from '@systemcraft/domain/fixtures/api/ai-provider-state.owner-openai.json' with { type: 'json' };
import saved from '@systemcraft/domain/fixtures/api/provider-key-result.saved.json' with { type: 'json' };
import meUser from '@systemcraft/domain/fixtures/api/me.user.json' with { type: 'json' };
import meta from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import { AiProviderSection } from './AiProviderSection';

// KEY-04 (D-50) against the KEY-01 fixtures: the AI provider section of Workspace settings.

const ME = meUser as Me;
const WS = ME.activeWorkspace.workspaceId;
const BASE = `/api/workspaces/${WS}/ai-provider`;
const KEY = 'sk-test-typed-in-the-browser-0000';

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, (body: unknown) => { status: number; json?: unknown }> = {};

beforeEach(() => {
  calls = [];
  routes = {};
  localStorage.clear();
  sessionStorage.clear();
  // jsdom has no layout: the dropdown (Radix Select) scrolls its options into view.
  Element.prototype.scrollIntoView = vi.fn();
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

function mount(ui: ReactNode, state: AiProviderState) {
  routes[`GET ${BASE}`] = () => ({ status: 200, json: state });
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

/** The key form; throws until it has rendered, so `waitFor` can wait for it. */
const form = () => {
  const element = document.querySelector<HTMLElement>('form[aria-label="AI provider key"]');
  if (!element) throw new Error('no key form yet');
  return element;
};
const banner = () => screen.getAllByRole('status').find((el) => el.dataset['tone'])!;

describe('KEY-04 · AI provider in Workspace settings (D-50)', () => {
  it('one dropdown picks the provider; Crest is listed but disabled where the server has no gateway address', async () => {
    mount(<AiProviderSection workspaceId={WS} />, ownerNone as AiProviderState);
    const f = await waitFor(form);
    expect(f.dataset['provider']).toBe('openai');
    expect(within(f).getByLabelText('API key')).toHaveAttribute('type', 'password');
    expect(banner()).toHaveTextContent('New AI jobs use: Simulated AI');
    await userEvent.click(within(f).getByRole('combobox', { name: 'Provider' }));
    const crest = await screen.findByRole('option', { name: /Crest LLM gateway/ });
    expect(crest).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: /OpenAI/ })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('"Save & test" checks the key, clears the field and shows the ready banner; nothing is stored in the browser', async () => {
    routes[`PUT ${BASE}/keys/openai`] = () => ({ status: 200, json: saved });
    mount(<AiProviderSection workspaceId={WS} />, ownerNone as AiProviderState);
    const field = within(await waitFor(form)).getByLabelText('API key');
    const button = within(form()).getByRole('button', { name: 'Save & test' });
    expect(button).toBeDisabled();
    await userEvent.type(field, KEY);
    await userEvent.click(button);

    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: `${BASE}/keys/openai`,
        body: { apiKey: KEY, test: true },
      }),
    );
    expect(field).toHaveValue('');
    await waitFor(() => expect(banner()).toHaveAttribute('data-tone', 'ready'));
    expect(banner()).toHaveTextContent('Your OpenAI API key is configured');
    expect(banner()).toHaveTextContent('You are ready to use the AI features');
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain(KEY);
  });

  it('"Save" stores the key without a test and says so', async () => {
    const unchecked = structuredClone(saved);
    unchecked.check = null as never;
    unchecked.key.status = 'unchecked';
    unchecked.state.providers[1]!.key!.status = 'unchecked';
    routes[`PUT ${BASE}/keys/openai`] = () => ({ status: 200, json: unchecked });
    mount(<AiProviderSection workspaceId={WS} />, ownerNone as AiProviderState);
    await userEvent.type(within(await waitFor(form)).getByLabelText('API key'), KEY);
    await userEvent.click(within(form()).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: `${BASE}/keys/openai`,
        body: { apiKey: KEY, test: false },
      }),
    );
    await waitFor(() => expect(banner()).toHaveAttribute('data-tone', 'info'));
    expect(banner()).toHaveTextContent('has not been tested yet');
    expect(within(form()).getByText('Not tested')).toBeInTheDocument();
  });

  it('a rejected key shows the server’s message and is not kept in the field', async () => {
    routes[`PUT ${BASE}/keys/openai`] = () => ({
      status: 422,
      json: {
        code: 'E_PROVIDER_KEY_INVALID',
        message:
          'The provider rejected this key. Check that it is a current key for this provider.',
        details: [{ field: '/apiKey', reason: 'rejected' }],
        nodeId: null,
        edgeId: null,
      },
    });
    mount(<AiProviderSection workspaceId={WS} />, ownerNone as AiProviderState);
    const field = within(await waitFor(form)).getByLabelText('API key');
    await userEvent.type(field, KEY);
    await userEvent.click(within(form()).getByRole('button', { name: 'Save & test' }));
    expect(await within(form()).findByRole('alert')).toHaveTextContent(
      'The provider rejected this key.',
    );
    expect(field).toHaveValue('');
  });

  it('a saved key shows only its last four characters, and can be tested, switched off and removed', async () => {
    routes[`POST ${BASE}/keys/openai/check`] = () => ({ status: 200, json: saved });
    routes[`PUT ${BASE}`] = (body) => ({
      status: 200,
      json: { ...(ownerOpenai as AiProviderState), active: (body as { active: string }).active },
    });
    routes[`DELETE ${BASE}/keys/openai`] = () => ({ status: 204 });
    mount(<AiProviderSection workspaceId={WS} />, ownerOpenai as AiProviderState);

    const f = await waitFor(form);
    expect(banner()).toHaveAttribute('data-tone', 'ready');
    expect(banner()).toHaveTextContent('••••9xQz');
    expect(within(f).getByLabelText('Key ending in 9xQz')).toHaveTextContent('••••9xQz');
    expect(within(f).getByText('In use')).toBeInTheDocument();
    expect(within(f).getByLabelText('Replace the API key')).toHaveValue('');

    await userEvent.click(within(f).getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(await within(f).findByText(/every routed model is available/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Use the platform’s AI instead/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({ method: 'PUT', path: BASE, body: { active: 'platform' } }),
    );

    await userEvent.click(within(form()).getByRole('button', { name: 'Remove key' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.path === `${BASE}/keys/openai`)).toBe(
        true,
      ),
    );
  });

  it('a member sees which AI is in use but cannot change the key', async () => {
    mount(<AiProviderSection workspaceId={WS} />, member as AiProviderState);
    expect(await screen.findByText(/Only a workspace owner or admin/)).toBeInTheDocument();
    expect(banner()).toHaveTextContent('OpenAI');
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(screen.queryByRole('button', { name: /Use the platform/ })).toBeNull();
  });

  it('ACC-05 a member is never told an untested workspace key is ready', async () => {
    mount(<AiProviderSection workspaceId={WS} />, member as AiProviderState);
    await screen.findByText(/Only a workspace owner or admin/);
    expect(banner()).toHaveAttribute('data-tone', 'neutral');
    expect(banner()).toHaveTextContent('New AI jobs use: OpenAI (this workspace’s key)');
    expect(banner()).not.toHaveTextContent(/ready|Your/);
  });

  it('ACC-06 a key that is too short or has a space says why, is not sent and stays in the field', async () => {
    mount(<AiProviderSection workspaceId={WS} />, ownerNone as AiProviderState);
    const field = within(await waitFor(form)).getByLabelText('API key');
    await userEvent.type(field, 'sk-short');
    await userEvent.click(within(form()).getByRole('button', { name: 'Save' }));
    expect(await within(form()).findByRole('alert')).toHaveTextContent(
      /An API key has at least \d+ characters\./,
    );
    expect(field).toHaveValue('sk-short');
    await userEvent.clear(field);
    await userEvent.type(field, 'sk-test with-a-space-in-the-middle');
    await userEvent.click(within(form()).getByRole('button', { name: 'Save' }));
    expect(await within(form()).findByRole('alert')).toHaveTextContent(
      'An API key has no spaces or line breaks.',
    );
    expect(field).toHaveValue('sk-test with-a-space-in-the-middle');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});
