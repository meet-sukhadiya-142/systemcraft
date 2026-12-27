import type { AiCheck, Meta } from '@systemcraft/domain';
import simulated from '@systemcraft/domain/fixtures/api/ai-check.simulated.json' with { type: 'json' };
import meta from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiConnectionDialog } from './AiConnection';
import { TooltipProvider } from './overlay';

// "Test connection": simulated mode, a live provider that answers, and one that does not. Every answer is
// mocked, so no test reaches a network or a model.

let calls: string[] = [];
let metaBody: Meta = meta as Meta;
let checkBody: AiCheck = simulated as AiCheck;

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${path}`);
    const json = path === '/api/ai/check' ? checkBody : metaBody;
    return new Response(JSON.stringify(json), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <AiConnectionDialog open onOpenChange={() => {}} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('AI connection', () => {
  it('B-AI-CHECK: simulated mode says no model is called, and the test still works', async () => {
    metaBody = { ...(meta as Meta), aiMode: 'simulated', routesVerified: null };
    checkBody = simulated as AiCheck;
    mount();
    expect(await screen.findByText(/Simulated: recorded answers/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Simulated AI is on');
    expect(calls).toContain('POST /api/ai/check');
    expect(screen.getByRole('button', { name: 'Test again' })).toBeInTheDocument();
  });

  it('B-AI-CHECK: a live provider that answers shows its levels, models and response time', async () => {
    metaBody = { ...(meta as Meta), aiMode: 'live', routesVerified: false, aiEfforts: [] };
    checkBody = {
      mode: 'live',
      ok: true,
      checkedAt: '2026-12-26T07:00:00.000Z',
      latencyMs: 182,
      modelsListed: 14,
      routesVerified: true,
      efforts: ['low', 'medium'],
      missingModels: 0,
      reason: null,
      message: 'The AI provider answered and every routed model is available.',
    };
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('182 ms')).toBeInTheDocument();
    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('low')).toBeInTheDocument();
    expect(screen.getByText('medium')).toBeInTheDocument();
  });

  it('B-AI-CHECK: an unreachable provider shows what to do next, in words, with no endpoint', async () => {
    metaBody = { ...(meta as Meta), aiMode: 'live', routesVerified: false, aiEfforts: [] };
    checkBody = {
      mode: 'live',
      ok: false,
      checkedAt: '2026-12-26T07:00:00.000Z',
      latencyMs: 40,
      modelsListed: null,
      routesVerified: false,
      efforts: [],
      missingModels: 0,
      reason: 'tls',
      message: 'The AI provider did not answer: certificate not trusted: add the CA.',
    };
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(screen.getByText('Not reachable')).toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('certificate not trusted');
    expect(document.body.textContent).not.toMatch(/https?:\/\//);
  });
});

describe('AI connection with the workspace’s own key (D-50)', () => {
  const ws = 'wsp_adalovelace2345a';
  const me = { activeWorkspace: { workspaceId: ws, role: 'owner' } };
  const ownState = (canManage: boolean) => ({
    active: 'openai',
    aiAvailable: true,
    mode: 'live',
    efforts: ['low', 'medium', 'high', 'advanced'],
    canManage,
    ...(canManage
      ? {
          providers: [
            { provider: 'crest', offered: false, key: null },
            {
              provider: 'openai',
              offered: true,
              key: {
                id: 'pcr_openaikey234567a',
                provider: 'openai',
                last4: 'FxkA',
                status: 'valid',
                efforts: ['low', 'medium', 'high', 'advanced'],
                checkedAt: '2026-12-26T10:00:00.000Z',
                createdBy: null,
                updatedAt: '2026-12-26T10:00:00.000Z',
                lastUsedAt: null,
              },
            },
          ],
        }
      : {}),
  });

  function stub(canManage: boolean) {
    vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? 'GET'} ${path}`);
      const json =
        path === '/api/me'
          ? me
          : path === `/api/workspaces/${ws}/ai-provider`
            ? ownState(canManage)
            : path === `/api/workspaces/${ws}/ai-provider/keys/openai/check`
              ? {
                  key: ownState(true).providers![1]!.key,
                  check: {
                    ...(simulated as AiCheck),
                    mode: 'live',
                    message: 'The provider accepted the key.',
                  },
                  state: ownState(true),
                }
              : { ...(meta as Meta), aiMode: 'simulated', routesVerified: null };
      return new Response(JSON.stringify(json), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
  }

  it('shows the workspace key as live, never "Simulated AI", and tests that key', async () => {
    stub(true);
    mount();
    expect(
      await screen.findByText(/Live: OpenAI \(this workspace’s key ••••FxkA\)/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Simulated AI')).toBeNull();
    expect(screen.getByText('Connected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() =>
      expect(calls).toContain(`POST /api/workspaces/${ws}/ai-provider/keys/openai/check`),
    );
    expect(calls).not.toContain('POST /api/ai/check');
  });

  it('a member sees the workspace key as live but cannot test it', async () => {
    stub(false);
    mount();
    expect(await screen.findByText(/Live: OpenAI \(this workspace’s key\)/)).toBeInTheDocument();
    expect(screen.queryByText('Simulated AI')).toBeNull();
    expect(screen.getByText(/Only a workspace owner or admin can test/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test connection' })).toBeDisabled();
  });
});
