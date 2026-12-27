import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('JOB-06 AI runs panel', () => {
  it('JOB-06 S4.6: “AI runs” opens a side sheet; a run opens its timeline, an LLM call its prompt, and Back returns', async () => {
    serve();
    renderWithClient(<JobsButton projectId={PROJECT_ID} versionId={VERSION_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'AI runs' }));
    const sheet = await screen.findByRole('dialog', { name: 'AI runs' });
    // The shared gateway budget is not shown to users: the panel holds runs and replays only.
    expect(within(sheet).queryByRole('region', { name: 'AI budget' })).not.toBeInTheDocument();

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
