import {
  type ArchitectureDoc,
  type CandidateEvent,
  type Finding,
  type Job,
  jobSchema,
  type SearchResult,
} from '@systemcraft/domain';
import queuedJson from '@systemcraft/domain/fixtures/api/job.queued.json' with { type: 'json' };
import metaJson from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { patchedDoc } from '@systemcraft/scenarios';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInspector } from '@/features/results';
import { keys } from '@/shared/api/queries';
import {
  FakeEventSource,
  type FakeReply,
  fakeApi,
  type FakeRequest,
  problem,
  renderWithClient,
  reply,
  testClient,
} from '@/shared/testing';
import { bundles, i1 } from '@/workers/testing';
import { diffOf } from './architect';
import { OptimisePanel } from './OptimisePanel';
import { pinnedOf, ReviewerFindings } from './ReviewerFindings';
import { type AssistantPort, enterProject, rememberSearch, useAssistant } from './store';

// AID-05 · the Architect's and the reviewer's screens over real engine runs, a fake API and a hand-driven stream.

const HEAD = 'ver_aaaaaaaaaaaaaaaa';
const NEXT = 'ver_bbbbbbbbbbbbbbbb';
const BASE_RUN = 'run_aaaaaaaaaaaaaaaa';
const BEST_RUN = 'run_bbbbbbbbbbbbbbbb';
const queued: Job = jobSchema.parse(queuedJson);
const PROJECT = queued.projectId;
const JOB = queued.jobId;
const cheaper: ArchitectureDoc = patchedDoc(
  i1(),
  { moves: [{ moveId: 'apigw_to_alb', targetIds: ['gw'], params: {} }], sizing: [] },
  bundles,
)!;
const REFS = { scopeId: 'scp_aaaaaaaaaaaaaaaa', coverageId: 'cov_aaaaaaaaaaaaaaaa' };
const OPTIMAL: SearchResult = {
  ...REFS,
  status: 'OPTIMAL',
  winnerRunId: BEST_RUN,
  certificateId: 'crt_aaaaaaaaaaaaaaaa',
};
const INCOMPLETE: SearchResult = {
  ...REFS,
  status: 'INCOMPLETE',
  reason: 'The limit of evaluated designs was reached.',
  bestVerifiedRunId: BEST_RUN,
};

const portOf = (over: Partial<AssistantPort> = {}): AssistantPort => ({
  projectId: PROJECT,
  canEdit: true,
  save: () => Promise.resolve(HEAD),
  basis: (versionId) => ({ versionId }),
  revision: () => 7,
  adopt: vi.fn(() => Promise.resolve()),
  restore: vi.fn(() => Promise.resolve()),
  runScenario: vi.fn(),
  edit: vi.fn(() => Promise.resolve()),
  focusNode: vi.fn(),
  trafficShares: () => null,
  ...over,
});

const architectJob = (over: Partial<Job> = {}): Job =>
  jobSchema.parse({
    ...queued,
    kind: 'architect',
    versionId: HEAD,
    destinationHeadVersionId: HEAD,
    requirementRev: null,
    basis: { versionId: HEAD },
    baselineRunId: BASE_RUN,
    ...over,
  });
const proposalOf = (state: 'checked' | 'applied' = 'checked'): NonNullable<Job['proposal']> => ({
  proposalId: 'prp_aaaaaaaaaaaaaaaa',
  jobId: JOB,
  state,
  appliedVersionId: state === 'applied' ? NEXT : null,
  checks: [{ gate: 'G9', status: 'pass' }],
  readyToApply: {
    proposalId: 'prp_aaaaaaaaaaaaaaaa',
    proposedVersionDoc: cheaper,
    diffSummary: 'Replace gw with an Application Load Balancer',
    versionOrigin: 'ai_architect',
    inputOrigins: {},
    baseVersionId: HEAD,
    baselineRunId: BASE_RUN,
    destinationHeadVersionId: HEAD,
    basisId: null,
  },
});
const proven = (over: Partial<Job> = {}) =>
  architectJob({
    status: 'succeeded',
    origin: 'fixture',
    llmCostMicroUsd: 0,
    search: OPTIMAL,
    proposal: proposalOf(),
    ...over,
  });

const runs: Record<string, ArchitectureDoc> = { [BASE_RUN]: i1(), [BEST_RUN]: cheaper };
const space = {
  switches: [
    {
      switchId: 'apigw_to_alb:gw',
      move: { moveId: 'apigw_to_alb', targetIds: ['gw'], params: {} },
    },
  ],
  sizing: [],
  locks: [],
  omitted: [{ site: 'client', reason: 'add_cdn: not said' }],
};
const counts = {
  evaluated: 2,
  duplicate: 0,
  excluded: 0,
  boundPruned: 0,
  unresolved: 0,
  unexplored: 0,
};

/** Serves one job, its search records and runs; `more` answers first. */
function serve(
  job: { current: Job },
  more: (r: FakeRequest) => FakeReply | undefined = () => undefined,
  { complete = true, findings = [] as Finding[] } = {},
) {
  const api = fakeApi((r) => {
    const own = more(r);
    if (own) return own;
    if (r.method === 'POST' && r.path === '/api/jobs')
      return reply({ jobId: job.current.jobId, status: 'queued', eventsUrl: 'x' }, 202);
    if (r.path === `/api/jobs/${job.current.jobId}`) return reply(job.current);
    if (r.path.startsWith('/api/search/scopes/')) return reply({ ...REFS, space });
    if (r.path.startsWith('/api/search/coverage/')) return reply({ ...REFS, counts, complete });
    if (r.path.startsWith('/api/search/certificates/'))
      return reply({ certificateId: 'crt_aaaaaaaaaaaaaaaa', slices: [{}] });
    if (r.path === '/api/findings') return reply({ findings, review: null });
    const doc = runs[r.path.split('/').at(-1) ?? ''];
    return doc
      ? reply({
          runId: r.path.split('/').at(-1),
          input: { doc },
          result: evaluate({ doc }, bundles),
          durationMs: 1,
        })
      : undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  return api;
}
const panel = (port = portOf(), client = testClient()) =>
  renderWithClient(<OptimisePanel port={port} doc={i1()} requirement={null} />, client);
const bodyOf = (r: FakeRequest | undefined) => r?.body as { input: Record<string, unknown> };
const result = () => screen.findByRole('region', { name: 'Search result' });

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.reset();
  localStorage.clear();
  sessionStorage.clear();
  useAssistant.setState({ projectId: null });
  enterProject(PROJECT);
  useInspector.getState().close();
});
afterEach(() => {
  configure({ reactStrictMode: false });
  cleanup();
  vi.unstubAllGlobals();
});

describe('AID-FR-18 starting the Architect', () => {
  it('improves the saved design at the load on screen, with what must stay locked', async () => {
    const api = serve({ current: architectJob() });
    panel(
      portOf({
        basis: (versionId) => ({ versionId, surge: { multiplier: 3, mode: 'sustained' } }),
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'PostgreSQL' }));
    await userEvent.click(screen.getByRole('button', { name: 'Find the lowest cost' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(bodyOf(api.calls('POST', '/api/jobs')[0]).input).toEqual({
      kind: 'architect',
      mode: 'improve',
      basis: { versionId: HEAD, surge: { multiplier: 3, mode: 'sustained' } },
      effort: 'medium',
      space: { locks: ['variant', 'tier', 'count'].map((what) => ({ nodeId: 'db', what })) },
    });
  });

  it('a search is sent once, also when the Assistant is closed and opened while it is sent', async () => {
    const api = serve({ current: architectJob() });
    useAssistant.setState({
      optimise: {
        jobId: null,
        request: { kind: 'architect', mode: 'improve', basis: { versionId: HEAD } },
      },
    });
    configure({ reactStrictMode: true });
    panel().unmount();
    panel();
    await waitFor(() => expect(useAssistant.getState().optimise.jobId).not.toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls('POST', '/api/jobs')).toHaveLength(1);
  });

  it('starts from numbers alone, and only from usable ones', async () => {
    const api = serve({ current: architectJob() });
    panel();
    await userEvent.click(screen.getByRole('radio', { name: 'From numbers' }));
    const rps = screen.getByRole('textbox', { name: 'Requests per second' });
    await userEvent.clear(rps);
    expect(screen.getByRole('button', { name: 'Find the lowest cost' })).toBeDisabled();
    await userEvent.type(rps, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Find the lowest cost' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(bodyOf(api.calls('POST', '/api/jobs')[0]).input).toMatchObject({
      mode: 'from_numbers',
      workload: { rps: 500, readShare: 0.8, payloadKB: 2 },
      constraints: { monthlyBudgetUsd: 1500, maxLatencyMs: 200 },
    });
  });

  it('from a description, the draft tab opens and the search waits for its draft', async () => {
    const api = serve({ current: architectJob() });
    panel();
    await userEvent.click(screen.getByRole('radio', { name: 'From a description' }));
    await userEvent.click(screen.getByRole('button', { name: 'Describe it' }));
    expect(useAssistant.getState()).toMatchObject({ tab: 'draft', draft: { thenOptimise: true } });
    expect(api.calls('POST', '/api/jobs')).toHaveLength(0);
  });

  it('a viewer sees no form', () => {
    serve({ current: architectJob() });
    panel(portOf({ canEdit: false }));
    expect(screen.queryByRole('form')).toBeNull();
  });
});

describe('AID-FR-17, 18 the live view and its result', () => {
  it('shows each design tried in words, and the best cost step by step', async () => {
    rememberSearch(JOB);
    serve({ current: architectJob({ status: 'running' }) });
    panel();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const candidate = (n: number, over: Partial<CandidateEvent>): CandidateEvent => ({
      candidateId: `cnd_${'abcdefgh'.charAt(n).repeat(16)}`,
      source: 'enumerator',
      switchesOn: [],
      sizing: [],
      inputHash: String(n).repeat(64),
      position: { branchId: 'b0', index: n },
      decision: 'kept',
      reasonCode: 'FEASIBLE_BEST',
      ...over,
    });
    const events = [
      candidate(1, { costMicroUsd: 1_400_000_000 }),
      candidate(2, {
        decision: 'rejected',
        reasonCode: 'FAIL_BUDGET',
        switchesOn: ['swap:db:nosql.dynamodb'],
      }),
      candidate(3, { costMicroUsd: 1_450_000_000, source: 'agent' }),
      candidate(4, { costMicroUsd: 946_140_880, switchesOn: ['apigw_to_alb:gw'] }),
    ];
    act(() => {
      events.forEach((data, i) =>
        FakeEventSource.latest.emit({ type: 'candidate', seq: i + 1, data }),
      );
      FakeEventSource.latest.emit({
        type: 'progress',
        seq: 9,
        data: { done: 4, total: 16, unit: 'designs' },
      });
    });
    const search = await screen.findByRole('region', { name: 'Search' });
    expect(search).toHaveTextContent('4 of 16 designs covered');
    expect(search).toHaveTextContent('Best cost so far:$1,400.00/mo→$946.14/mo');
    const list = within(search).getByRole('list', { name: 'Designs tried, newest first' });
    expect(list).toHaveTextContent('Replace API Gateway with an Application Load Balancer');
    expect(list).toHaveTextContent('Replace PostgreSQL with DynamoDBover the budget');
    expect(screen.queryByRole('region', { name: 'Search result' })).toBeNull();
  });

  it('a proven improvement is compared run by run, and applied as one step that can be undone', async () => {
    rememberSearch(JOB);
    const job = { current: proven() };
    const port = portOf({
      adopt: vi.fn(async () => {
        job.current = proven({ proposal: proposalOf('applied') });
      }),
    });
    const api = serve(job, (r) =>
      r.path === `/api/jobs/${JOB}/apply` ? reply({ versionId: NEXT }, 201) : undefined,
    );
    panel(port);
    const shown = await result();
    expect(shown).toHaveTextContent('Proven lowest cost');
    const table = await within(shown).findByRole('table');
    await userEvent.click(
      within(table).getByRole('button', { name: /^Proposed monthly cost: \$946\.14/ }),
    );
    expect(useInspector.getState().target).toMatchObject({ runId: BEST_RUN });
    expect(within(shown).getByRole('list', { name: 'What changes' })).toHaveTextContent(
      'Removed: API Gateway',
    );
    expect(
      within(shown).getByRole('img', { name: 'Original: 6 components, 1 changed' }),
    ).toBeVisible();
    expect(within(shown).queryByText(/Applied/)).toBeNull();

    await userEvent.click(within(shown).getByRole('button', { name: 'Apply to the canvas' }));
    expect(await within(shown).findByText(/Applied to your design/)).toBeInTheDocument();
    expect(api.calls('POST', `/api/jobs/${JOB}/apply`)[0]?.body).toMatchObject({
      expectedHeadVersionId: HEAD,
      basis: { versionId: HEAD },
      dirty: false,
    });
    await userEvent.click(within(shown).getByRole('button', { name: 'Undo' }));
    expect(port.restore).toHaveBeenCalledWith(HEAD);
  });

  it('INCOMPLETE offers Continue search and never Apply', async () => {
    rememberSearch(JOB);
    const api = serve(
      { current: architectJob({ status: 'degraded', search: INCOMPLETE }) },
      undefined,
      { complete: false },
    );
    panel();
    const shown = await result();
    expect(shown).toHaveTextContent('Search not finished');
    expect(await within(shown).findByText(/^Best design so far/)).toBeInTheDocument();
    expect(within(shown).queryByRole('button', { name: /Apply/ })).toBeNull();
    await userEvent.click(await within(shown).findByRole('button', { name: 'Continue search' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(bodyOf(api.calls('POST', '/api/jobs')[0]).input).toEqual({
      kind: 'architect',
      mode: 'continue',
      resumeOf: JOB,
    });
  });

  it('covered without a certificate: the verdict is pending, with no label and no Apply', async () => {
    rememberSearch(JOB);
    serve({ current: architectJob({ status: 'degraded', search: INCOMPLETE }) });
    panel();
    expect(
      await screen.findByText('Coverage complete — verdict pending certificate'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Proven/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Apply|Continue/ })).toBeNull();
  });
});

describe('AID-FR-19 a stale proof is never applied', () => {
  const stale = async (port: AssistantPort, more?: (r: FakeRequest) => FakeReply | undefined) => {
    rememberSearch(JOB);
    const api = serve({ current: proven() }, more);
    panel(port);
    await userEvent.click(await screen.findByRole('button', { name: 'Apply to the canvas' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'This result no longer matches your design',
    });
    return { api, dialog };
  };

  it('an edit made meanwhile gives both choices: search again', async () => {
    const { api, dialog } = await stale(portOf({ save: () => Promise.resolve(NEXT) }));
    expect(dialog).toHaveTextContent('Your design changed after this search started.');
    expect(api.calls('POST', `/api/jobs/${JOB}/apply`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: /^Re-run the Architect/ }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(bodyOf(api.calls('POST', '/api/jobs')[0]).input).toMatchObject({
      mode: 'improve',
      basis: { versionId: NEXT },
    });
  });

  it('AIA-10 · a result about an earlier design says so before anyone applies it', async () => {
    rememberSearch(JOB);
    const api = serve({ current: proven() }, (r) =>
      r.path === `/api/projects/${PROJECT}`
        ? reply({ project: { headVersionId: NEXT } })
        : undefined,
    );
    panel(portOf({ save: () => Promise.resolve(NEXT) }));
    expect(await screen.findByText(/about an earlier version of the design/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Search again' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(bodyOf(api.calls('POST', '/api/jobs')[0]).input).toMatchObject({
      mode: 'improve',
      basis: { versionId: NEXT },
    });
  });

  it('or keep it as an edit of your own, without a claim', async () => {
    const port = portOf({ save: () => Promise.resolve(NEXT) });
    const { api, dialog } = await stale(port);
    expect(dialog).toHaveTextContent('Your edit is not certified and makes no savings claim.');
    await userEvent.click(
      within(dialog).getByRole('button', { name: /^Save the proposed design/ }),
    );
    expect(port.edit).toHaveBeenCalledWith(cheaper);
    expect(api.calls('POST', `/api/jobs/${JOB}/apply`)).toHaveLength(0);
    expect(screen.queryByText(/Applied to your design/)).toBeNull();
  });

  it("another load on screen, or the server's own refusal, is stale too", async () => {
    const other = await stale(
      portOf({
        basis: (versionId) => ({ versionId, surge: { multiplier: 3, mode: 'sustained' } }),
      }),
    );
    expect(other.dialog).toHaveTextContent('not the traffic this result was proven for');
    cleanup();
    const refused = await stale(portOf(), (r) =>
      r.path.endsWith('/apply') ? problem(409, 'E_PROOF_STALE', 'Stale') : undefined,
    );
    expect(refused.dialog).toHaveTextContent('it cannot be applied');
  });
});

const finding = (over: Partial<Finding> = {}): Finding => ({
  findingId: 'fnd_aaaaaaaaaaaaaaaa',
  source: 'reviewer',
  item: 'J7',
  severity: 'info',
  nodeIds: ['gw', 'lb'],
  message: 'Two front doors do the same job.',
  fixMoveId: 'apigw_to_alb',
  status: 'open',
  target: { kind: 'version', versionId: HEAD },
  ...over,
});

describe('AID-FR-20 to 25 reviewer findings', () => {
  const show = (
    findings: Finding[],
    {
      port = portOf(),
      target = { versionId: HEAD } as { versionId: string } | { proposalId: string },
      applied = null as string | null,
      review = { jobId: JOB, status: 'succeeded' } as object | null,
      meta = {},
    } = {},
  ) => {
    const job = { current: architectJob({ kind: 'review', status: 'succeeded' }) };
    const list = { current: findings };
    const api = serve(job, (r) => {
      if (r.method === 'PATCH') {
        const { status } = r.body as { status: Finding['status'] };
        list.current = list.current.map((f) => ({ ...f, status }));
        return reply(list.current[0]);
      }
      return r.path === '/api/findings' ? reply({ findings: list.current, review }) : undefined;
    });
    const client = testClient();
    client.setQueryData(keys.meta, { ...metaJson, ...meta });
    renderWithClient(
      <ReviewerFindings port={port} doc={i1()} target={target} appliedVersionId={applied} />,
      client,
    );
    return { api, port };
  };

  it('names the weakness, shows its components on the canvas and starts the fix with its change pinned', async () => {
    const { port } = show([finding()]);
    const card = await screen.findByRole('listitem');
    expect(card).toHaveTextContent('Effort to run');
    expect(card).toHaveTextContent('Reviewed: saved version');
    await userEvent.click(within(card).getByRole('button', { name: 'Show API Gateway' }));
    expect(port.focusNode).toHaveBeenCalledWith('gw');
    await userEvent.click(within(card).getByRole('button', { name: 'Fix' }));
    expect(useAssistant.getState()).toMatchObject({
      tab: 'optimise',
      optimise: {
        request: {
          mode: 'improve',
          basis: { versionId: HEAD },
          pinnedMove: { moveId: 'apigw_to_alb', targetIds: ['gw'] },
        },
      },
    });
  });

  it('a finding on a proposal can be fixed only once it is applied, and then on that version', async () => {
    const target = {
      kind: 'proposal' as const,
      proposalId: 'prp_aaaaaaaaaaaaaaaa',
      appliedVersionId: null,
    };
    const of = { proposalId: 'prp_aaaaaaaaaaaaaaaa' };
    show([finding({ target })], { target: of });
    expect(await screen.findByRole('button', { name: 'Fix' })).toBeDisabled();
    expect(screen.getByText('Apply the proposal first')).toBeInTheDocument();
    cleanup();
    show([finding({ target })], { target: of, applied: NEXT });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix' }));
    expect(useAssistant.getState().optimise.request).toMatchObject({ basis: { versionId: NEXT } });
  });

  it('a finding is set aside on the server, and can be brought back', async () => {
    const { api } = show([finding()]);
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(await screen.findByText('Dismissed (1)')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Dismissed (1)'));
    await userEvent.click(screen.getByRole('button', { name: 'Bring back' }));
    expect(await screen.findByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    expect(api.requests.filter((r) => r.method === 'PATCH').map((r) => r.body)).toEqual([
      { status: 'dismissed' },
      { status: 'open' },
    ]);
  });

  it('"not reviewed" and "nothing found" are different; on demand is said', async () => {
    show([], { review: null, meta: { reviewAutoRun: false } });
    expect(await screen.findByText('This design has not been reviewed yet.')).toBeInTheDocument();
    expect(screen.getByText(/Reviewer: on demand/)).toBeInTheDocument();
    cleanup();
    show([]);
    expect(await screen.findByText('Reviewed: no weakness found.')).toBeInTheDocument();
  });

  it('Run review saves first and reviews that version; it waits while one runs or live routes are unchecked', async () => {
    const { api } = show([], { review: null });
    await userEvent.click(await screen.findByRole('button', { name: 'Run review' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]?.body).toMatchObject({
      kind: 'review',
      versionId: HEAD,
      input: { kind: 'review' },
    });
    cleanup();
    show([], {
      review: null,
      meta: { aiMode: 'live', routesVerified: null, aiEfforts: ['high'] },
    });
    // Live mode, and the selected effort (medium) is not one this deployment verified.
    expect(await screen.findByRole('button', { name: 'Run review' })).toBeDisabled();
    cleanup();
    useAssistant.setState({ effort: 'high' });
    show([], { review: null, meta: { aiMode: 'live', aiEfforts: ['high'] } });
    expect(await screen.findByRole('button', { name: 'Run review' })).toBeEnabled();
  });

  it('a change of a connection is pinned to that connection', () => {
    const doc = i1();
    const queue = { fixMoveId: 'make_async_via_queue' as const };
    expect(pinnedOf({ ...queue, nodeIds: ['app', 'db'] }, doc)).toEqual({
      moveId: 'make_async_via_queue',
      targetIds: [doc.edges.find((e) => e.source === 'app' && e.target === 'db')!.id],
    });
    expect(pinnedOf({ ...queue, nodeIds: ['db', 'app'] }, doc)).toBeNull();
  });
});

it('the difference of a design with itself is empty', () => {
  expect(diffOf(i1(), i1()).lines).toEqual([]);
});
