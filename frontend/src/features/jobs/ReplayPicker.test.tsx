import type { Job, JobEvent, Me, RecordingSummary } from '@systemcraft/domain';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplayPicker } from './ReplayPicker';
import {
  FakeEventSource,
  JOB_ID,
  PROJECT_ID,
  SCRIPTED,
  VERSION_ID,
  fakeApi,
  meGuest,
  meUser,
  queuedJob,
  recordings,
  renderWithClient,
  reply,
  succeededJob,
} from './testing';

const published = recordings.recordings[0]!;
const teamOnly: RecordingSummary = {
  ...published,
  recordingId: 'rec_teamrecording234',
  label: 'Team review',
  visibility: 'team',
  publishedAt: null,
};
const draft: RecordingSummary = {
  ...published,
  recordingId: 'rec_flashsaledraft23',
  kind: 'draft',
  label: 'Flash-sale draft',
};

/** The recorded events as a replay appends them: same steps, `origin: 'replay'`, no charge. */
const REPLAYED: JobEvent[] = SCRIPTED.map((event) =>
  event.type === 'llm_call' ? { ...event, data: { ...event.data, origin: 'replay' } } : event,
);

function serve(me: Me, list: RecordingSummary[]) {
  const job = { current: queuedJob as Job };
  const api = fakeApi((request) => {
    if (request.path === '/api/me') return reply(me);
    if (request.path === '/api/recordings') return reply({ recordings: list });
    if (request.method === 'POST' && request.path === '/api/jobs') {
      return reply(
        { jobId: JOB_ID, status: 'queued', eventsUrl: `/api/jobs/${JOB_ID}/events` },
        202,
      );
    }
    if (request.path === `/api/jobs/${JOB_ID}`) return reply(job.current);
    const publish = /^\/api\/recordings\/([^/]+)\/publish$/.exec(request.path);
    if (request.method === 'POST' && publish) {
      const recording = list.find((r) => r.recordingId === publish[1])!;
      Object.assign(recording, { visibility: 'judge', publishedAt: '2026-12-23T11:00:00.000Z' });
      return reply({
        ...recording,
        projectId: PROJECT_ID,
        sourceJobId: JOB_ID,
        inputDigest: 'd',
        events: [],
        result: null,
        traceId: 'trc_scriptedreview23',
      });
    }
    return undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  return { api, job };
}

const itemOf = async (label: string) => (await screen.findByText(label)).closest('li')!;

describe('JOB-06 and JOB-08 replay picker', () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('JOB-06: lists the fixture recordings and replays one in this project, ending “Replayed” with no charge', async () => {
    const { api, job } = serve(meUser, [...recordings.recordings]);
    renderWithClient(<ReplayPicker projectId={PROJECT_ID} versionId={VERSION_ID} />);

    const item = await itemOf('Checkout review');
    expect(item).toHaveTextContent('Published for judges');
    expect(item).toHaveTextContent('Design review · release dev · prompts stub');
    await userEvent.click(within(item).getByRole('button', { name: 'Replay Checkout review' }));

    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toEqual({
      kind: 'review',
      projectId: PROJECT_ID,
      versionId: VERSION_ID,
      idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_.:-]{8,128}$/),
      input: { kind: 'review', replay: { recordingId: published.recordingId } },
    });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const outcome = screen.getByRole('region', { name: 'Replay of Checkout review' });
    job.current = { ...succeededJob, origin: 'replay' };
    act(() => REPLAYED.forEach((event) => FakeEventSource.latest.emit(event)));
    await waitFor(() => expect(within(outcome).getByRole('status')).toHaveTextContent('Succeeded'));
    expect(within(outcome).getByRole('status')).toHaveTextContent('Replayed');
    expect(within(outcome).getByRole('status')).toHaveTextContent('AI charge $0.00');
    expect(outcome).toHaveTextContent(
      'Replayed: the recorded result is now stored in this project. No model was called and nothing was charged.',
    );
  });

  it('JOB-07: E_REPLAY_MISMATCH shows every difference and offers no live fallback', async () => {
    serve(meUser, [...recordings.recordings]);
    renderWithClient(<ReplayPicker projectId={PROJECT_ID} versionId={VERSION_ID} />);
    await userEvent.click(
      within(await itemOf('Checkout review')).getByRole('button', {
        name: 'Replay Checkout review',
      }),
    );
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const message = 'The recording does not match: question.text, release.imageId.';
    act(() => {
      FakeEventSource.latest.emit({
        type: 'error',
        seq: 1,
        data: { code: 'E_REPLAY_MISMATCH', message, retryable: false },
      });
      FakeEventSource.latest.emit({ type: 'done', seq: 2, data: { status: 'failed' } });
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent('no live AI call was made');
    expect(screen.queryByRole('button', { name: /live/i })).not.toBeInTheDocument();
  });

  it('JOB-08: a judge session sees no Publish action; a kind that needs its question cannot replay from here', async () => {
    serve(meGuest, [published, draft]);
    renderWithClient(<ReplayPicker projectId={PROJECT_ID} versionId={VERSION_ID} />);
    const item = await itemOf('Flash-sale draft');
    expect(within(item).getByRole('button', { name: 'Replay Flash-sale draft' })).toBeDisabled();
    expect(item).toHaveTextContent('AI draft recordings replay with their original question');
    expect(screen.getByRole('button', { name: 'Replay Checkout review' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Publish/ })).not.toBeInTheDocument();
  });

  it('JOB-08: a team session publishes a team recording for judges only after confirming', async () => {
    const { api } = serve(meUser, [{ ...teamOnly }]);
    renderWithClient(<ReplayPicker projectId={PROJECT_ID} versionId={VERSION_ID} />);
    const item = await itemOf('Team review');
    expect(item).toHaveTextContent('Team only');
    await userEvent.click(
      await within(item).findByRole('button', { name: 'Publish Team review for judges' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Publish “Team review” for judges?' });
    expect(api.calls('POST', `/api/recordings/${teamOnly.recordingId}/publish`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls('POST', `/api/recordings/${teamOnly.recordingId}/publish`)).toHaveLength(1);
    expect(await itemOf('Team review')).toHaveTextContent('Published for judges');
  });

  it('JOB-08: a viewer (read-only) can see recordings but neither replay nor publish them', async () => {
    serve(meUser, [published, { ...teamOnly }]);
    renderWithClient(<ReplayPicker projectId={PROJECT_ID} versionId={VERSION_ID} readOnly />);
    await itemOf('Team review');
    expect(screen.queryByRole('button', { name: /Replay|Publish/ })).not.toBeInTheDocument();
  });
});
