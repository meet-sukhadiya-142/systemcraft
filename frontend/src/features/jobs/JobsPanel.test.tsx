import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BudgetIndicator } from './BudgetIndicator';
import { JobsButton } from './JobsPanel';
import {
  PROJECT_ID,
  VERSION_ID,
  budget,
  fakeApi,
  meUser,
  projectTraces,
  prompt,
  recordings,
  renderWithClient,
  reply,
  trace,
} from './testing';

const routes: Record<string, unknown> = {
  '/api/budget': budget,
  '/api/me': meUser,
  '/api/recordings': recordings,
  [`/api/projects/${PROJECT_ID}/traces`]: projectTraces,
  [`/api/traces/${trace.traceId}`]: trace,
  [`/api/traces/${trace.traceId}/spans/spn_spanllmcall23456/prompt`]: prompt,
};

function serve(overrides: Record<string, unknown> = {}) {
  const all = { ...routes, ...overrides };
  const api = fakeApi((request) => (request.path in all ? reply(all[request.path]) : undefined));
  vi.stubGlobal('fetch', api.fetch);
  return api;
}

afterEach(() => vi.unstubAllGlobals());

describe('JOB-03 budget indicator', () => {
  it('JOB-03: the preview budget shows $0.00 spent and reserved of $10.00, state OK, the workspace share and the simulated note', async () => {
    serve();
    renderWithClient(<BudgetIndicator />);
    const section = await screen.findByRole('region', { name: 'AI budget' });
    expect(section).toHaveTextContent('$0.00 spent · $0.00 reserved of $10.00');
    expect(section).toHaveTextContent('OK');
    expect(section).toHaveTextContent('This workspace: $0.00 spent · $0.00 reserved');
    expect(section).toHaveTextContent('Simulated AI');
    expect(screen.getByRole('meter', { name: 'AI budget used' })).toHaveAttribute(
      'aria-valuetext',
      '$0.00 of $10.00 (0%)',
    );
  });

  it('JOB-03: a ledger past 85% reads “Demo reserve only”, with unknown usage called out', async () => {
    serve({
      '/api/budget': {
        ...budget,
        spentMicroUsd: 8_200_000,
        reservedMicroUsd: 600_000,
        unknownUsageCalls: 2,
        state: 'demo_only',
      },
    });
    renderWithClient(<BudgetIndicator />);
    const section = await screen.findByRole('region', { name: 'AI budget' });
    expect(section).toHaveTextContent('$8.20 spent · $0.60 reserved of $10.00');
    expect(section).toHaveTextContent('Demo reserve only');
    expect(section).toHaveTextContent('2 calls with unknown usage');
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', '$8.80 of $10.00 (88%)');
  });
});

describe('JOB-06 AI runs panel', () => {
  it('JOB-06 S4.6: “AI runs” opens a side sheet; a run opens its timeline, an LLM call its prompt, and Back returns', async () => {
    serve();
    renderWithClient(<JobsButton projectId={PROJECT_ID} versionId={VERSION_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'AI runs' }));
    const sheet = await screen.findByRole('dialog', { name: 'AI runs' });
    expect(await within(sheet).findByRole('region', { name: 'AI budget' })).toBeInTheDocument();

    await userEvent.click(await within(sheet).findByRole('button', { name: /Design review/ }));
    expect(within(sheet).getByText('Design review · Succeeded')).toBeInTheDocument();
    await userEvent.click(
      await within(sheet).findByRole('button', { name: 'View prompt: review' }),
    );
    expect(
      await within(sheet).findByText('Review the design of project Checkout API.'),
    ).toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole('button', { name: 'Back to the trace' }));
    expect(await within(sheet).findByRole('list', { name: 'Spans' })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Back to the runs' }));
    expect(
      await within(sheet).findByRole('list', { name: 'Runs in this project' }),
    ).toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole('tab', { name: 'Replays' }));
    expect(await within(sheet).findByText('Checkout review')).toBeVisible();

    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
