import type { ArchitectureDoc, EngineInput } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initPreview,
  requestPreview,
  resetPreview,
  setPreviewConnector,
  usePreview,
} from '@/features/results';
import { api } from '@/shared/api/client';
import { createPreviewApi } from '@/workers/previewApi';
import { bundles, i1, node, previewBundle, valid } from '@/workers/testing';
import { FailureButton, FailureDialog, FailureStrip } from './LazyFailures';
import { ScenarioBar } from './ScenarioBar';
import { type EditorPort, resetScenarios } from './store';

vi.mock('@/shared/api/client', () => ({ api: vi.fn() }));

/** Every input the worker evaluated, and a gate that can hold the next answers back. */
const seen: EngineInput[] = [];
let gate: Promise<void> = Promise.resolve();
setPreviewConnector(() => {
  const worker = createPreviewApi();
  return {
    ...worker,
    evaluate: async (request) => {
      seen.push(request.input);
      const reply = await worker.evaluate(request);
      await gate;
      return reply;
    },
  };
});

const editor: EditorPort = {
  projectId: 'prj_a',
  canStore: true,
  save: () => Promise.resolve(null),
  apply: vi.fn(() => Promise.resolve()),
};
const client = new QueryClient();
function Screen({ doc, port = editor }: { doc: ArchitectureDoc; port?: EditorPort }) {
  const labelOf = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <QueryClientProvider client={client}>
      <ScenarioBar editor={{ ...port, canStore: false }} />
      <FailureButton />
      <FailureStrip labelOf={labelOf} nodeToFix={(id) => doc.nodes.find((n) => n.id === id)} />
      <FailureDialog doc={doc} labelOf={labelOf} editor={port} />
    </QueryClientProvider>
  );
}
async function open(doc = i1(), port?: EditorPort) {
  requestPreview(doc);
  await waitFor(() => expect(usePreview.getState().result).not.toBeNull());
  const view = render(<Screen doc={doc} {...(port ? { port } : {})} />);
  await userEvent.click(screen.getByRole('button', { name: 'Failure tests' }));
  await screen.findByRole('region', { name: 'Run one test' });
  return view;
}
const row = (name: RegExp) => screen.getByRole('row', { name });
const group = (name: string) => within(screen.getByRole('group', { name }));
const swept = () => screen.findByText(/^The design keeps working in/);

beforeEach(async () => {
  gate = Promise.resolve();
  seen.length = 0;
  resetPreview();
  resetScenarios();
  await initPreview(previewBundle);
  vi.mocked(api)
    .mockReset()
    .mockImplementation((method, path, body) => {
      if (method !== 'POST') return Promise.resolve(previewBundle as never);
      const { doc, scenario } = body as EngineInput;
      const result = valid(evaluate({ doc, ...(scenario ? { scenario } : {}) }, bundles));
      const { inputHash, resultHash } = result;
      return Promise.resolve({ runId: 'run_aaaaaaaaaaaaaaaa', inputHash, resultHash } as never);
    });
});
afterEach(cleanup);

describe('SCN-12 failure tests', () => {
  it('shows a failure on the canvas, and Reset brings back the original hash without a save', async () => {
    await open();
    const { inputHash } = usePreview.getState();
    await userEvent.click(
      group('Lose the database primary').getByRole('button', { name: 'PostgreSQL' }),
    );
    const strip = await screen.findByRole('region', { name: 'Failure test' });
    expect(strip).toHaveTextContent('Failure test at 1×: PostgreSQL loses its primary');
    await waitFor(() => expect(strip).toHaveTextContent('No: throughput'));
    await waitFor(() => expect(strip).toHaveTextContent('1,250 RPS0 RPS'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // The save status still compares the saved workload with the server.
    expect(usePreview.getState().baseHashes?.inputHash).toBe(inputHash);
    expect(usePreview.getState().inputHash).not.toBe(inputHash);

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(usePreview.getState().inputHash).toBe(inputHash));
    expect(screen.queryByRole('region', { name: 'Failure test' })).toBeNull();
    expect(vi.mocked(api).mock.calls.filter(([method]) => method !== 'GET')).toEqual([]);
    expect(editor.apply).not.toHaveBeenCalled();
  });

  it('offers a test only where it fits, and says why a component is left out', async () => {
    const doc = i1();
    node(doc, 'app').policies = { autoscaling: { min: 2, max: 10, target: 0.7 } };
    await open(doc);
    expect(group('Empty the cache').getAllByRole('button')).toHaveLength(1);
    const pool = group('Lose one instance').getByRole('button');
    expect(pool).toBeDisabled();
    expect(pool).toHaveAccessibleName(/autoscaled pool has no fixed instance/);
    await swept();
    expect(screen.getByText(/It scales automatically/)).toBeVisible();
  });

  it('ends a test when an edit removes the component it acts on', async () => {
    await open();
    await userEvent.click(group('Empty the cache').getByRole('button'));
    await waitFor(() => expect(usePreview.getState().intact).not.toBeNull());
    const doc = i1();
    doc.nodes = doc.nodes.filter((n) => n.id !== 'cache');
    doc.edges = doc.edges.filter((e) => e.source !== 'cache' && e.target !== 'cache');
    act(() => requestPreview(doc));
    await waitFor(() => expect(usePreview.getState().failure).toBeNull());
    await waitFor(() => expect(usePreview.getState().status).toBe('ready'));
  });
});

describe('SCN-12 N+1', () => {
  it('49: sweeps I1 at 1× and at 3×, with the budget apart from survival', async () => {
    await open();
    expect(await swept()).toHaveTextContent('1 of 2 cases');
    expect(row(/one instance/)).toHaveTextContent(/Yes.*Over budget/);
    expect(row(/primary/)).toHaveTextContent(/No: throughput/);
    expect(row(/as drawn/)).toHaveTextContent('Yes');

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('radio', { name: '3×' }));
    seen.length = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Failure tests' }));
    expect(await swept()).toHaveTextContent('0 of 2 cases');
    expect(screen.getByText(/3,000 requests per second/)).toBeVisible();
    const sweep = seen.filter((input) => input.scenario?.kind === 'whatif');
    expect(sweep.map((i) => i.scenario)).toMatchObject([
      { patch: { nodeId: 'app' }, surge: { multiplier: 3 } },
      { patch: { nodeId: 'db' }, surge: { multiplier: 3 } },
    ]);
  });

  it('verifies one row with its document and scenario, never a version', async () => {
    await open();
    await swept();
    await userEvent.click(
      screen.getByRole('button', { name: /^Verify App service on the server/ }),
    );
    expect(await within(row(/one instance/)).findByText('Verified by the server')).toBeVisible();
    const [, path, body] = vi.mocked(api).mock.calls.find(([method]) => method === 'POST')!;
    expect(path).toBe('/api/engine/runs');
    expect(body).toEqual({
      projectId: 'prj_a',
      doc: i1(),
      scenario: { kind: 'whatif', patch: { op: 'replicas_minus_one', nodeId: 'app' } },
    });
    expect(row(/primary/)).not.toHaveTextContent('Verified');
  });

  it('says so when the server disagrees or refuses', async () => {
    await open();
    await swept();
    vi.mocked(api).mockResolvedValueOnce({ runId: 'run_b', inputHash: 'x', resultHash: 'y' });
    await userEvent.click(screen.getByRole('button', { name: /^Verify App service/ }));
    expect(await screen.findByText('The server’s result differs')).toBeVisible();
    vi.mocked(api).mockRejectedValueOnce(new Error('Too many requests'));
    await userEvent.click(screen.getByRole('button', { name: /^Verify PostgreSQL/ }));
    expect(await screen.findByText('Too many requests')).toBeVisible();
  });

  it('drops late answers when the design changes mid-sweep', async () => {
    let release = () => {};
    const view = await (async () => {
      requestPreview(i1());
      await waitFor(() => expect(usePreview.getState().result).not.toBeNull());
      gate = new Promise((resolve) => (release = resolve));
      const rendered = render(<Screen doc={i1()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Failure tests' }));
      await screen.findByText(/^Working through 2 cases/);
      return rendered;
    })();
    const doc = i1();
    node(doc, 'app').config['replicas'] = 1;
    view.rerender(<Screen doc={doc} />);
    release();
    expect(await swept()).toHaveTextContent('0 of 2 cases');
    expect(row(/one instance/)).toHaveTextContent('No: throughput');
  });

  it('shows a row that fails instead of leaving it out', async () => {
    await open();
    await swept();
    gate = Promise.reject(new Error('The worker stopped'));
    gate.catch(() => {});
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Failure tests' }));
    expect(await swept()).toHaveTextContent('2 cases could not be worked out');
    expect(screen.getAllByText(/The worker stopped/)).toHaveLength(2);
  });

  it('an idle design has no eligible tiers, and a viewer cannot verify', async () => {
    const doc = i1();
    doc.workload.rps = 0;
    await open(doc, { ...editor, canStore: false });
    expect(await screen.findByText('No eligible tiers')).toBeVisible();
    expect(screen.queryByText(/keeps working in/)).toBeNull();
    cleanup();
    resetScenarios();
    await open(i1(), { ...editor, canStore: false });
    await swept();
    expect(screen.queryByRole('button', { name: /^(Verify|Scale)/ })).toBeNull();
  });
});
