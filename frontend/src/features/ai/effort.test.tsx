import { type Job, jobSchema } from '@systemcraft/domain';
import queuedJson from '@systemcraft/domain/fixtures/api/job.queued.json' with { type: 'json' };
import settingsJson from '@systemcraft/domain/fixtures/api/settings.workspace.json' with { type: 'json' };
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/shared/api/queries';
import { FakeEventSource, fakeApi, reply, renderWithClient, testClient } from '@/shared/testing';
import { i1 } from '@/workers/testing';
import { DraftPanel } from './DraftPanel';
import { EffortSelect, useWorkspaceEffort } from './EffortSelect';
import { effortBlockedReason } from './effort';
import { type AssistantPort, describeProject, enterProject, useAssistant } from './store';

// AIA-09 · the "AI effort" selector: its workspace default, the platform cap and what jobs it sends.

const WORKSPACE = 'wsp_adaworkspace234a';
const PROJECT = 'prj_aaaaaaaaaaaaaaaa';
const queuedJob: Job = jobSchema.parse(queuedJson);

const settingsWith = (values: Record<string, unknown>) => ({
  ...settingsJson,
  values: { ...settingsJson.values, ...values },
  source: {
    ...settingsJson.source,
    ...Object.fromEntries(Object.keys(values).map((key) => [key, 'workspace'])),
  },
});

function Panel({ workspaceId = WORKSPACE }: { workspaceId?: string }) {
  useWorkspaceEffort(workspaceId);
  return <EffortSelect workspaceId={workspaceId} />;
}

function serve(settings: unknown, job = queuedJob) {
  const api = fakeApi((r) => {
    if (r.method === 'GET' && r.path === `/api/workspaces/${WORKSPACE}/settings`)
      return reply(settings);
    if (r.method === 'POST' && r.path === '/api/jobs')
      return reply({ jobId: job.jobId, status: 'queued', eventsUrl: 'x' }, 202);
    if (r.path === `/api/jobs/${job.jobId}`) return reply(job);
    return undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  return api;
}

beforeEach(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.reset();
  localStorage.clear();
  sessionStorage.clear();
  useAssistant.setState({
    projectId: null,
    effort: 'medium',
    effortWorkspace: null,
    effortChosen: false,
  });
  enterProject(PROJECT);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the AI effort selector', () => {
  it('defaults to Medium, marked recommended, with no supporting text under the selector', async () => {
    serve(settingsJson);
    renderWithClient(<Panel />);
    const select = await screen.findByRole('combobox', { name: 'AI effort' });
    expect(select).toHaveTextContent('Medium');
    expect(
      screen.queryByText('Balanced quality and cost; the default for every job.'),
    ).not.toBeInTheDocument();
    await userEvent.click(select);
    expect(screen.getByRole('option', { name: /Medium · Recommended/ })).toBeInTheDocument();
  });

  it('takes the workspace default once it loads', async () => {
    serve(settingsWith({ 'ai.effort': 'low' }));
    renderWithClient(<Panel />);
    const select = await screen.findByRole('combobox', { name: 'AI effort' });
    await waitFor(() => expect(select).toHaveTextContent('Low'));
    expect(useAssistant.getState().effort).toBe('low');
  });

  it('disables levels above the platform cap and ones the deployment does not offer', async () => {
    serve(settingsWith({ 'ai.maxEffort': 'high' }));
    renderWithClient(<Panel />);
    await userEvent.click(await screen.findByRole('combobox', { name: 'AI effort' }));
    const advanced = screen.getByRole('option', { name: /^Advanced/ });
    expect(advanced).toHaveAttribute('data-disabled');
    expect(advanced).toHaveTextContent('Limited by your administrator');
    const high = screen.getByRole('option', { name: /^High/ });
    expect(high).not.toHaveAttribute('data-disabled');
  });

  it('clamps the workspace default to the platform ceiling and submits the clamped level', async () => {
    const api = serve(settingsWith({ 'ai.effort': 'high', 'ai.maxEffort': 'medium' }));
    renderWithClient(<Panel />);
    const select = await screen.findByRole('combobox', { name: 'AI effort' });
    await waitFor(() => expect(select).toHaveTextContent('Medium'));
    expect(useAssistant.getState().effort).toBe('medium');
    const port: AssistantPort = {
      projectId: PROJECT,
      canEdit: true,
      save: () => Promise.resolve('ver_aaaaaaaaaaaaaaaa'),
      basis: (versionId) => ({ versionId }),
      revision: () => 1,
      adopt: vi.fn(() => Promise.resolve()),
      restore: vi.fn(() => Promise.resolve()),
      runScenario: vi.fn(),
      openFailures: vi.fn(),
      edit: vi.fn(() => Promise.resolve()),
      focusNode: vi.fn(),
      trafficShares: () => null,
    };
    renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox'), 'A checkout for flash sales');
    await user.click(screen.getByRole('button', { name: 'Draft the design' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      input: { kind: 'draft', effort: 'medium' },
    });
  });

  describe('A5 the workspace default counts from the first job on', () => {
    const port: AssistantPort = {
      projectId: PROJECT,
      canEdit: true,
      save: () => Promise.resolve('ver_aaaaaaaaaaaaaaaa'),
      basis: (versionId) => ({ versionId }),
      revision: () => 1,
      adopt: vi.fn(() => Promise.resolve()),
      restore: vi.fn(() => Promise.resolve()),
      runScenario: vi.fn(),
      openFailures: vi.fn(),
      edit: vi.fn(() => Promise.resolve()),
      focusNode: vi.fn(),
      trafficShares: () => null,
    };
    const sent = async (api: ReturnType<typeof serve>) => {
      await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
      return (api.calls('POST', '/api/jobs')[0]!.body as { input: Record<string, unknown> }).input;
    };

    it('"Describe it" leaves the level to the server while the settings are still loading', async () => {
      const api = serve(settingsWith({ 'ai.effort': 'low' }));
      describeProject(PROJECT, 'A small shop for $900 a month');
      // The panel alone: nothing has read the workspace's settings yet.
      renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
      expect(await sent(api)).not.toHaveProperty('effort');
    });

    it('"Describe it" does not send a level left over from an earlier default', async () => {
      const api = serve(settingsWith({ 'ai.effort': 'low' }));
      useAssistant.setState({ effort: 'medium', effortWorkspace: WORKSPACE, effortChosen: false });
      describeProject(PROJECT, 'A small shop for $900 a month');
      renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
      expect(await sent(api)).not.toHaveProperty('effort');
    });

    it('a level somebody picked is kept, also for "Describe it"', async () => {
      const api = serve(settingsWith({ 'ai.effort': 'low' }));
      renderWithClient(<Panel />);
      await userEvent.click(await screen.findByRole('combobox', { name: 'AI effort' }));
      await userEvent.click(screen.getByRole('option', { name: /^High/ }));
      describeProject(PROJECT, 'A small shop for $900 a month');
      renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
      expect(await sent(api)).toMatchObject({ effort: 'high' });
    });

    it('follows a default that changes while the app is open, unless somebody picked a level', async () => {
      const client = testClient();
      serve(settingsWith({ 'ai.effort': 'medium' }));
      renderWithClient(<Panel />, client);
      const select = await screen.findByRole('combobox', { name: 'AI effort' });
      await waitFor(() => expect(useAssistant.getState().effortWorkspace).toBe(WORKSPACE));
      client.setQueryData(keys.settings(WORKSPACE), settingsWith({ 'ai.effort': 'low' }));
      await waitFor(() => expect(select).toHaveTextContent('Low'));
      await userEvent.click(select);
      await userEvent.click(screen.getByRole('option', { name: /^High/ }));
      client.setQueryData(keys.settings(WORKSPACE), settingsWith({ 'ai.effort': 'medium' }));
      await waitFor(() => expect(select).toHaveTextContent('High'));
      expect(useAssistant.getState().effort).toBe('high');
    });
  });

  it('moves the choice down when the platform ceiling drops below it', async () => {
    const client = testClient();
    serve(settingsWith({ 'ai.effort': 'high', 'ai.maxEffort': 'advanced' }));
    renderWithClient(<Panel />, client);
    const select = await screen.findByRole('combobox', { name: 'AI effort' });
    await waitFor(() => expect(select).toHaveTextContent('High'));
    client.setQueryData(
      keys.settings(WORKSPACE),
      settingsWith({ 'ai.effort': 'high', 'ai.maxEffort': 'medium' }),
    );
    await waitFor(() => expect(select).toHaveTextContent('Medium'));
    expect(useAssistant.getState().effort).toBe('medium');
  });

  it('sends the chosen effort on the jobs it submits', async () => {
    const api = serve(settingsJson);
    renderWithClient(<Panel />);
    const port: AssistantPort = {
      projectId: PROJECT,
      canEdit: true,
      save: () => Promise.resolve('ver_aaaaaaaaaaaaaaaa'),
      basis: (versionId) => ({ versionId }),
      revision: () => 1,
      adopt: vi.fn(() => Promise.resolve()),
      restore: vi.fn(() => Promise.resolve()),
      runScenario: vi.fn(),
      openFailures: vi.fn(),
      edit: vi.fn(() => Promise.resolve()),
      focusNode: vi.fn(),
      trafficShares: () => null,
    };
    renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('combobox', { name: 'AI effort' }));
    await user.click(screen.getByRole('option', { name: /^High/ }));
    await user.type(screen.getByRole('textbox'), 'A checkout for flash sales');
    await user.click(screen.getByRole('button', { name: 'Draft the design' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      input: { kind: 'draft', effort: 'high' },
    });
  });
});

describe('which levels are unavailable', () => {
  const limits = (available: readonly ('low' | 'medium' | 'high' | 'advanced')[] | undefined) => ({
    maxEffort: 'advanced' as const,
    available,
  });

  it('marks no level unavailable while meta loads or the live provider is unverified', () => {
    for (const level of ['low', 'medium', 'high', 'advanced'] as const) {
      expect(effortBlockedReason(level, limits(undefined))).toBeNull();
      expect(effortBlockedReason(level, limits([]))).toBeNull();
    }
  });

  it('marks only the levels a partial list leaves out', () => {
    expect(effortBlockedReason('medium', limits(['low', 'medium']))).toBeNull();
    expect(effortBlockedReason('high', limits(['low', 'medium']))).toBe('Not available right now');
  });

  it('puts the ceiling before availability', () => {
    expect(effortBlockedReason('high', { maxEffort: 'medium', available: [] })).toBe(
      'Limited by your administrator',
    );
  });
});
