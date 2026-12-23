import type { Job } from '@systemcraft/domain';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobStateChip } from './JobStateChip';
import { useJobState } from './sse/jobStore';
import {
  FakeEventSource,
  JOB_ID,
  SCRIPTED,
  fakeApi,
  manualTimers,
  problem,
  queuedJob,
  renderWithClient,
  reply,
  runningJob,
  succeededJob,
  testClient,
  wrapper,
} from './testing';

const JOB_PATH = `/api/jobs/${JOB_ID}`;
const CANCEL_PATH = `${JOB_PATH}/cancel`;

/** The job record changes as the test goes; every GET answers with the current one. */
function serveJob(first: Job, cancel?: ReturnType<typeof reply>) {
  const job = { current: first };
  const api = fakeApi((request) => {
    if (request.method === 'GET' && request.path === JOB_PATH) return reply(job.current);
    if (request.method === 'POST' && request.path === CANCEL_PATH) return cancel;
    return undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  return { job, api };
}

const status = () => screen.getByRole('status');

async function streamOpened() {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.latest;
}

describe('JOB-04 job state chip', () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('JOB-04: the chip follows the scripted stream to the job’s final status, origin and charge', async () => {
    const { job } = serveJob(queuedJob);
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    expect(await screen.findByText('Queued')).toBeInTheDocument();

    const source = await streamOpened();
    expect(source.url).toBe(`${JOB_PATH}/events`);
    act(() => SCRIPTED.slice(0, 8).forEach((event) => source.emit(event)));
    expect(status()).toHaveTextContent('Running');
    expect(status()).toHaveTextContent('Writing the answer · 2/3 steps');
    expect(status()).toHaveTextContent('Simulated');
    expect(status()).toHaveTextContent('AI charge $0.00');

    job.current = succeededJob;
    act(() => SCRIPTED.slice(8).forEach((event) => source.emit(event)));
    await waitFor(() => expect(status()).toHaveTextContent('Succeeded'));
    expect(status()).toHaveTextContent('Simulated');
    expect(status()).toHaveTextContent('AI charge $0.00');
    expect(screen.queryByRole('button', { name: 'Cancel this job' })).not.toBeInTheDocument();
    expect(source.closed).toBe(true);
  });

  it('JOB-04: Cancel (keyboard) on a running job → 202 shows “Cancelling…” until done cancelled shows “Cancelled”', async () => {
    const { job, api } = serveJob(
      runningJob,
      reply({ status: 'running', cancelRequested: true }, 202),
    );
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    const source = await streamOpened();
    act(() => source.emit(SCRIPTED[0]!));
    expect(status()).toHaveTextContent('Loading the design');

    const cancel = screen.getByRole('button', { name: 'Cancel this job' });
    await userEvent.tab();
    expect(cancel).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(status()).toHaveTextContent('Cancelling…'));
    expect(api.calls('POST', CANCEL_PATH)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Cancel this job' })).not.toBeInTheDocument();

    job.current = { ...runningJob, status: 'cancelled', finishedAt: runningJob.createdAt };
    act(() => source.emit({ type: 'done', seq: 2, data: { status: 'cancelled' } }));
    await waitFor(() => expect(status()).toHaveTextContent('Cancelled'));
    expect(status()).not.toHaveTextContent('Cancelling');
  });

  it('JOB-FR-08: Cancel on a queued job → 200 shows “Cancelled” at once', async () => {
    serveJob(queuedJob, reply({ status: 'cancelled' }));
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this job' }));
    await waitFor(() => expect(status()).toHaveTextContent('Cancelled'));
  });

  it('JOB-04: Cancel on a job that already ended (409 E_JOB_STATE) refetches it and shows its final status', async () => {
    const { job, api } = serveJob(
      runningJob,
      problem(409, 'E_JOB_STATE', 'The job is already succeeded.'),
    );
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    await streamOpened();
    job.current = succeededJob;
    await userEvent.click(screen.getByRole('button', { name: 'Cancel this job' }));
    await waitFor(() => expect(status()).toHaveTextContent('Succeeded'));
    expect(api.calls('GET', JOB_PATH)).toHaveLength(2);
    expect(FakeEventSource.latest.closed).toBe(true);
  });

  it('JOB-04: a job that has already ended shows its record without opening a stream', async () => {
    serveJob({
      ...succeededJob,
      status: 'blocked',
      error: { code: 'E_BUDGET_BLOCKED', message: 'Over budget.' },
    });
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    expect(await screen.findByText('Blocked by budget')).toBeInTheDocument();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('JOB-04: an unconfirmed rate shows “Paid AI unavailable (rates unconfirmed)” and an unknown charge, never $0', async () => {
    serveJob({
      ...succeededJob,
      status: 'degraded',
      llmCostMicroUsd: null,
      error: { code: 'E_RATES_UNCONFIRMED', message: 'No confirmed rate for gpt-x.' },
    });
    renderWithClient(<JobStateChip jobId={JOB_ID} />);
    expect(await screen.findByText('Paid AI unavailable (rates unconfirmed)')).toBeInTheDocument();
    expect(status()).toHaveTextContent('AI charge unknown');
  });

  it('JOB-04: a viewer (read-only) sees a running job without Cancel', async () => {
    serveJob(runningJob);
    renderWithClient(<JobStateChip jobId={JOB_ID} readOnly />);
    const source = await streamOpened();
    act(() => source.emit(SCRIPTED[0]!));
    expect(status()).toHaveTextContent('Running');
    expect(screen.queryByRole('button', { name: 'Cancel this job' })).not.toBeInTheDocument();
  });

  it('JOB-04: reconnecting after the final ID — a stream the server ends at once stops once the record shows the job ended', async () => {
    const { job } = serveJob(runningJob);
    const clock = manualTimers();
    const client = testClient();
    const { result } = renderHook(
      () => useJobState(JOB_ID, { EventSourceImpl: FakeEventSource, timers: clock.timers }),
      { wrapper: wrapper(client) },
    );
    const source = await streamOpened();
    job.current = succeededJob;
    act(() => source.fail());
    expect(clock.delays).toEqual([1000]);
    await waitFor(() => expect(result.current.state?.status).toBe('succeeded'));
    expect(clock.pending()).toBe(0);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
