import {
  type AdvisorMessage,
  type Clarification,
  type ConfirmedRequirement,
  type Job,
  type RenderedAnswer,
  jobSchema,
} from '@systemcraft/domain';
import queuedJson from '@systemcraft/domain/fixtures/api/job.queued.json' with { type: 'json' };
import requirementJson from '@systemcraft/domain/fixtures/api/requirement.json' with { type: 'json' };
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeEventSource,
  type FakeReply,
  type FakeRequest,
  fakeApi,
  problem,
  renderWithClient,
  reply,
} from '@/shared/testing';
import { useInspector } from '@/features/results';
import { i1, previewBundle } from '@/workers/testing';
import { AdvisorChat } from './AdvisorChat';
import { applyProposal } from './applyFlow';
import { ClarificationForm } from './ClarificationForm';
import { DraftPanel } from './DraftPanel';
import { DRAFT_EXAMPLES } from './examples';
import { Rendered } from './Rendered';
import { RequirementsChecklist } from './RequirementsChecklist';
import {
  type AssistantPort,
  describeProject,
  enterProject,
  rememberThread,
  suggestQuestion,
  useAssistant,
} from './store';

// AIA-09 · the Assistant's screens against the committed shapes, a fake API and a hand-driven event stream.

vi.mock('@/features/results', async (original) => {
  const { evaluate } = await import('@systemcraft/engine');
  const { bundles } = await import('@/workers/testing');
  return {
    ...(await original<typeof import('@/features/results')>()),
    // The worker's engine, without a worker.
    evaluatePreview: async (input: Parameters<typeof evaluate>[0]) => ({
      result: evaluate(input, bundles),
    }),
  };
});

const queuedJob: Job = jobSchema.parse(queuedJson);
const HEAD = 'ver_aaaaaaaaaaaaaaaa';
const NEXT = 'ver_bbbbbbbbbbbbbbbb';
const THREAD = 'thr_aaaaaaaaaaaaaaaa';
const RUN = 'run_aaaaaaaaaaaaaaaa';
const OTHER_RUN = 'run_bbbbbbbbbbbbbbbb';
const PROJECT = queuedJob.projectId;

const portOf = (over: Partial<AssistantPort> = {}): AssistantPort => ({
  projectId: PROJECT,
  canEdit: true,
  save: () => Promise.resolve(HEAD),
  basis: (versionId) => ({ versionId, surge: { multiplier: 3, mode: 'sustained' } }),
  revision: () => 7,
  adopt: vi.fn(() => Promise.resolve()),
  restore: vi.fn(() => Promise.resolve()),
  runScenario: vi.fn(),
  openFailures: vi.fn(),
  edit: vi.fn(() => Promise.resolve()),
  focusNode: vi.fn(),
  trafficShares: () => null,
  ...over,
});

const draftJob = (over: Partial<Job> = {}): Job =>
  jobSchema.parse({
    ...queuedJob,
    kind: 'draft',
    versionId: HEAD,
    destinationHeadVersionId: HEAD,
    requirementRev: null,
    ...over,
  });
const proposal = (jobId: string): NonNullable<Job['proposal']> => ({
  proposalId: 'prp_aaaaaaaaaaaaaaaa',
  jobId,
  state: 'checked',
  appliedVersionId: null,
  checks: [
    { gate: 'G1', status: 'pass' },
    { gate: 'G3', status: 'warn' },
  ],
  readyToApply: {
    proposalId: 'prp_aaaaaaaaaaaaaaaa',
    proposedVersionDoc: i1(),
    diffSummary: 'Drafted from the requirement: 6 components and 6 connections',
    versionOrigin: 'ai_draft',
    inputOrigins: {},
    baseVersionId: HEAD,
    baselineRunId: null,
    destinationHeadVersionId: HEAD,
    basisId: null,
  },
});

/** Serves one job, which a test replaces as it moves on. */
function serve(
  job: { current: Job },
  more: (r: FakeRequest) => FakeReply | undefined = () => undefined,
) {
  const api = fakeApi((r) => {
    const own = more(r);
    if (own) return own;
    if (r.method === 'POST' && r.path === '/api/jobs') {
      return reply({ jobId: job.current.jobId, status: 'queued', eventsUrl: 'x' }, 202);
    }
    if (r.path === `/api/jobs/${job.current.jobId}`) return reply(job.current);
    return undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  return api;
}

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

describe('Rendered answers (AIA-FR-11)', () => {
  const answer: RenderedAnswer = {
    origin: 'fixture',
    withheldClaims: 2,
    segments: [
      { kind: 'text', text: 'Monthly cost is <b>' },
      {
        kind: 'metric',
        claimId: 'c1',
        display: '$946.14',
        links: [{ runId: RUN, pointer: '/cost/totalMicroUsd' }],
      },
      { kind: 'text', text: ', and it saves ' },
      {
        kind: 'metric',
        claimId: 'c2',
        display: '$2,395.20',
        links: [
          { runId: RUN, pointer: '/cost/totalMicroUsd' },
          { runId: OTHER_RUN, pointer: '/cost/totalMicroUsd' },
        ],
      },
      {
        kind: 'citation',
        factId: 'alb-layer7-routing',
        cardId: 'loadBalancer',
        sourceUrl: 'https://docs.aws.amazon.com/x',
      },
    ],
  };

  it('a figure opens its run, a difference opens both, and text is never markup', async () => {
    const { container } = renderWithClient(<Rendered answer={answer} />);
    expect(container.querySelector('b')).toBeNull();
    expect(container).toHaveTextContent('Monthly cost is <b>');
    await userEvent.click(screen.getByRole('button', { name: /^\$946\.14/ }));
    expect(useInspector.getState().target).toEqual({
      source: 'run',
      runId: RUN,
      pointer: '/cost/totalMicroUsd',
    });
    await userEvent.click(screen.getByRole('button', { name: /^\$2,395\.20/ }));
    expect(useInspector.getState().target).toMatchObject({ runId: OTHER_RUN, vsRunId: RUN });
  });

  it('a citation names its card and source, and withheld statements are counted', async () => {
    renderWithClient(<Rendered answer={answer} />);
    await userEvent.click(screen.getByRole('button', { name: 'Source 1: Load balancer' }));
    expect(await screen.findByRole('link', { name: /docs\.aws\.amazon\.com/ })).toHaveAttribute(
      'href',
      'https://docs.aws.amazon.com/x',
    );
    expect(screen.getByText(/2 statements were withheld/)).toBeInTheDocument();
  });
});

describe('Clarification form (AIA-FR-18)', () => {
  const text = 'Shop with budget $3,000 a month, budget $2,500 a month';
  const clarification: Clarification = {
    clarificationId: 'clr_aaaaaaaaaaaaaaaa',
    textHash: 'a'.repeat(64),
    items: [
      {
        itemId: 'conflict:budgetUsd',
        field: 'budgetUsd',
        kind: 'conflict',
        spans: [
          [17, 31],
          [40, 54],
        ],
        message: 'Two budgets are given.',
        options: [
          { kind: 'use_span', spanIndex: 0, label: 'Use $3,000 a month' },
          { kind: 'use_span', spanIndex: 1, label: 'Use $2,500 a month' },
        ],
      },
      {
        itemId: 'missing_required:rateLimitRps:payments.checkout',
        field: 'rateLimitRps',
        kind: 'missing_required',
        spans: [],
        message: 'The provider rate limit is needed.',
        options: [{ kind: 'typed', unit: 'rps', min: 1, max: 1000, label: 'Rate limit' }],
      },
    ],
  };

  it('marks both spans, takes a value only within its range, and answers every question', async () => {
    const onAnswer = vi.fn();
    const { container } = renderWithClient(
      <ClarificationForm
        clarification={clarification}
        sourceJobId="job_aaaaaaaaaaaaaaaa"
        text={text}
        pending={false}
        onAnswer={onAnswer}
      />,
    );
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      '$3,000 a month',
      '$2,500 a month',
    ]);
    const go = screen.getByRole('button', { name: 'Continue the draft' });
    await userEvent.click(screen.getByRole('radio', { name: 'Use $2,500 a month' }));
    const limit = screen.getByRole('textbox', { name: /Rate limit/ });
    await userEvent.type(limit, '5000');
    expect(screen.getByRole('alert')).toHaveTextContent('from 1 to 1,000');
    expect(go).toBeDisabled();
    await userEvent.clear(limit);
    await userEvent.type(limit, '500');
    await userEvent.click(go);
    expect(onAnswer).toHaveBeenCalledWith({
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
      sourceJobId: 'job_aaaaaaaaaaaaaaaa',
      textHash: 'a'.repeat(64),
      items: [
        { itemId: 'conflict:budgetUsd', optionIndex: 1 },
        {
          itemId: 'missing_required:rateLimitRps:payments.checkout',
          optionIndex: 0,
          value: 500,
        },
      ],
    });
  });
});

describe('Draft panel (AIA-FR-17, AIA-FR-19)', () => {
  it('sends the text against the saved design, and Apply works before the explanation is there', async () => {
    const job = { current: draftJob({ status: 'running' }) };
    const api = serve(job, (r) => {
      if (!r.path.endsWith('/apply')) return undefined;
      const { proposal: stored } = job.current;
      job.current = {
        ...job.current,
        proposal: { ...stored!, state: 'applied', appliedVersionId: NEXT },
      };
      return reply(
        { versionId: NEXT, headVersionId: NEXT, origin: 'ai_draft', requirementRev: 1 },
        201,
      );
    });
    const port = portOf();
    renderWithClient(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Flash sale' }));
    await userEvent.click(screen.getByRole('button', { name: 'Draft the design' }));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      kind: 'draft',
      projectId: PROJECT,
      versionId: HEAD,
      input: { kind: 'draft', requirement: DRAFT_EXAMPLES[0].text },
    });

    job.current = { ...job.current, proposal: proposal(job.current.jobId) };
    FakeEventSource.latest.emit({
      seq: 1,
      type: 'partial_result',
      data: { kind: 'proposal', ref: 'prp_aaaaaaaaaaaaaaaa' },
    });
    const card = await screen.findByRole('region', { name: 'Proposed design' });
    // I1 costs $3,341 against $1,500: never called feasible, best or optimal.
    expect(await within(card).findByText(/does not meet the target/)).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/feasible|best design|optimal/i);
    expect(screen.getByText(/You can apply the design now/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Apply to the canvas' }));
    await waitFor(() => expect(port.adopt).toHaveBeenCalledWith(NEXT, 7));
    expect(await within(card).findByRole('button', { name: 'Applied' })).toBeDisabled();
    expect(api.requests.find((r) => r.path.endsWith('/apply'))!.body).toEqual({
      expectedHeadVersionId: HEAD,
      requirementRev: null,
      clientRev: 7,
      dirty: false,
    });
  });

  it('AIA-10 · shows the draft’s traffic assumptions, then marks its words once the design has moved on', async () => {
    const applied = { ...proposal(queuedJob.jobId), state: 'applied' as const };
    const job = { current: draftJob({ status: 'succeeded', proposal: applied }) };
    const api = serve(job);
    useAssistant.setState((s) => ({ draft: { ...s.draft, jobId: queuedJob.jobId } }));
    const port = portOf({
      trafficShares: (draft) => <p>{draft ? 'Shares of the draft' : 'Shares on the canvas'}</p>,
    });
    const moved = i1();
    moved.layout = {};
    const { rerender } = renderWithClient(
      <DraftPanel port={port} doc={moved} requirementRev={null} />,
    );
    expect(await screen.findByText('Shares on the canvas')).toBeInTheDocument();
    // Moving a component changes no result.
    expect(screen.queryByText(/You have changed the design/)).toBeNull();
    const edited = i1();
    edited.edges[0]!.share = { write: 0.1 };
    rerender(<DraftPanel port={port} doc={edited} requirementRev={null} />);
    expect(await screen.findByText(/You have changed the design since/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review it now' }));
    expect(useAssistant.getState().tab).toBe('review');
    // Nothing that costs money started by itself.
    expect(api.calls('POST', '/api/jobs')).toHaveLength(0);
  });

  it('AI-05 · an applied draft that was undone can be applied again: its version is the design again', async () => {
    const applied = {
      ...proposal(queuedJob.jobId),
      state: 'applied' as const,
      appliedVersionId: NEXT,
    };
    const job = { current: draftJob({ status: 'succeeded', proposal: applied }) };
    const api = serve(job);
    useAssistant.setState((s) => ({ draft: { ...s.draft, jobId: queuedJob.jobId } }));
    const port = portOf();
    // The canvas shows the draft: it is applied, and there is nothing to apply again.
    const { rerender } = renderWithClient(
      <DraftPanel port={port} doc={i1()} requirementRev={null} />,
    );
    const card = await screen.findByRole('region', { name: 'Proposed design' });
    expect(within(card).getByRole('button', { name: 'Applied' })).toBeDisabled();
    // Undo empties the canvas again.
    const empty = { ...i1(), nodes: [], edges: [] };
    rerender(<DraftPanel port={port} doc={empty} requirementRev={null} />);
    const again = await within(card).findByRole('button', { name: 'Apply it again' });
    expect(again).toBeEnabled();
    await userEvent.click(again);
    // The version the draft became comes back whole, with the draft's workload and targets.
    await waitFor(() => expect(port.restore).toHaveBeenCalledWith(NEXT));
    // The proposal was applied once on the server; applying it again is no second apply.
    expect(api.requests.filter((r) => r.path.endsWith('/apply'))).toHaveLength(0);
    rerender(<DraftPanel port={port} doc={i1()} requirementRev={null} />);
    expect(await within(card).findByRole('button', { name: 'Applied' })).toBeDisabled();
  });

  it('a question is answered with the text it was asked about', async () => {
    const clarification: Clarification = {
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
      textHash: 'a'.repeat(64),
      items: [
        {
          itemId: 'missing_required:budgetUsd',
          field: 'budgetUsd',
          kind: 'missing_required',
          spans: [],
          message: 'The monthly budget is needed.',
          options: [{ kind: 'typed', unit: 'usd', min: 1, max: 1e6, label: 'Monthly budget' }],
        },
      ],
    };
    const job = {
      current: draftJob({
        status: 'succeeded',
        result: { type: 'clarification', id: clarification.clarificationId, clarification },
      }),
    };
    const api = serve(job);
    renderWithClient(<DraftPanel port={portOf()} doc={i1()} requirementRev={null} />);
    const box = screen.getByRole('textbox', { name: 'Describe the system you need' });
    await userEvent.type(box, 'A small shop');
    await userEvent.click(screen.getByRole('button', { name: 'Draft the design' }));
    const value = await screen.findByRole('textbox', { name: /Monthly budget/ });
    // Typing on in the box does not change what the questions are about.
    await userEvent.type(box, ' and more');
    await userEvent.type(value, '900');
    await userEvent.click(screen.getByRole('button', { name: 'Continue the draft' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(2));
    expect(api.calls('POST', '/api/jobs')[1]!.body).toMatchObject({
      input: {
        requirement: 'A small shop',
        answers: { items: [{ itemId: 'missing_required:budgetUsd', value: 900 }] },
      },
    });
  });

  it('"Describe it" sends its text once the project is open', async () => {
    const api = serve({ current: draftJob({ status: 'running' }) });
    describeProject(PROJECT, 'A small shop for $900 a month');
    enterProject(PROJECT);
    renderWithClient(<DraftPanel port={portOf()} doc={i1()} requirementRev={null} />);
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(useAssistant.getState().draft.autoSend).toBe(false);
  });

  it('"Describe it" pays for one draft, also when React runs its effects twice', async () => {
    const api = serve({ current: draftJob({ status: 'running' }) });
    describeProject(PROJECT, 'A small shop for $900 a month');
    enterProject(PROJECT);
    configure({ reactStrictMode: true });
    renderWithClient(<DraftPanel port={portOf()} doc={i1()} requirementRev={null} />);
    await waitFor(() => expect(useAssistant.getState().draft.jobId).not.toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls('POST', '/api/jobs')).toHaveLength(1);
  });

  it('a draft that fails says so, and that nothing changed', async () => {
    serve({
      current: draftJob({
        status: 'failed',
        error: { code: 'E_GRAPH_INVALID', message: 'No valid design came back.' },
      }),
    });
    useAssistant.getState().setDraft({ jobId: queuedJob.jobId, text: 'x', sentText: 'x' });
    renderWithClient(<DraftPanel port={portOf()} doc={i1()} requirementRev={null} />);
    expect(
      await screen.findByText(/No valid design came back\. Your design has not changed/),
    ).toBeInTheDocument();
  });

  it('text over 2,000 characters is not sent', async () => {
    serve({ current: draftJob() });
    useAssistant.getState().setDraft({ text: 'a'.repeat(2001) });
    renderWithClient(<DraftPanel port={portOf()} doc={i1()} requirementRev={null} />);
    expect(screen.getByRole('alert')).toHaveTextContent('2,001/2,000');
    expect(screen.getByRole('button', { name: 'Draft the design' })).toBeDisabled();
  });
});

describe('Apply guards (AIA-FR-19)', () => {
  const job = () => {
    const base = draftJob({ status: 'succeeded', requirementRev: 2 });
    return { ...base, proposal: proposal(base.jobId) };
  };

  it('a moved head or requirement asks first, and applies only when confirmed', async () => {
    const api = fakeApi((r) =>
      r.path.endsWith('/apply')
        ? reply(
            { versionId: NEXT, headVersionId: NEXT, origin: 'ai_draft', requirementRev: 4 },
            201,
          )
        : undefined,
    );
    vi.stubGlobal('fetch', api.fetch);
    const port = portOf({ save: () => Promise.resolve(NEXT) });
    expect(await applyProposal(job(), 3, port)).toEqual({
      status: 'drifted',
      changed: ['design', 'requirement'],
    });
    expect(api.requests).toEqual([]);
    expect(await applyProposal(job(), 3, port, true)).toMatchObject({ status: 'applied' });
    expect(api.requests[0]!.body).toMatchObject({
      expectedHeadVersionId: NEXT,
      requirementRev: 3,
      confirmChangedHead: true,
    });
  });

  it('a head that moves during the call asks too; unsaved edits are never applied over', async () => {
    vi.stubGlobal('fetch', fakeApi(() => problem(409, 'E_HEAD_CHANGED', 'Moved')).fetch);
    expect(await applyProposal(job(), 2, portOf())).toEqual({
      status: 'drifted',
      changed: ['design'],
    });
    const unsaved = portOf({ save: () => Promise.resolve(null) });
    expect(await applyProposal(job(), 2, unsaved)).toMatchObject({ status: 'failed' });
  });
});

describe('Advisor chat (AIA-FR-21)', () => {
  const message = (role: 'user' | 'assistant', change: Partial<AdvisorMessage>) => ({
    messageId: `msg_${(role === 'user' ? 'a' : 'b').repeat(16)}`,
    threadId: THREAD,
    versionId: HEAD,
    role,
    createdAt: '2026-12-26T00:00:00.000Z',
    ...change,
  });
  const say = (text: string): RenderedAnswer => ({
    origin: 'fixture',
    withheldClaims: 0,
    segments: [{ kind: 'text', text }],
  });
  const adviseJob = (over: Partial<Job> = {}) =>
    draftJob({ kind: 'advise', threadId: THREAD, ...over });

  it('a question carries the load on screen, and its answer joins the thread', async () => {
    const job = { current: adviseJob({ status: 'running' }) };
    const api = serve(job, (r) =>
      r.path === `/api/advisor/threads/${THREAD}`
        ? reply({
            threadId: THREAD,
            projectId: PROJECT,
            messages: [
              message('user', { question: 'Why is the database amber?' }),
              ...(job.current.status === 'succeeded'
                ? [message('assistant', { answer: say('It is busy.') })]
                : []),
            ],
          })
        : undefined,
    );
    renderWithClient(<AdvisorChat port={portOf()} doc={i1()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Why is the database amber?' }));
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      kind: 'advise',
      input: { basis: { versionId: HEAD, surge: { multiplier: 3 } } },
    });
    // The question the job has already stored is not shown twice.
    await waitFor(() => expect(useAssistant.getState().threadId).toBe(THREAD));
    await waitFor(() => expect(screen.getAllByText('Why is the database amber?')).toHaveLength(1));
    job.current = adviseJob({
      status: 'succeeded',
      result: { type: 'advisor_message', id: 'msg_bbbbbbbbbbbbbbbb' },
    });
    FakeEventSource.latest.emit({ seq: 1, type: 'done', data: { status: 'succeeded' } });
    expect(await screen.findByText('It is busy.')).toBeInTheDocument();
    await waitFor(() => expect(useAssistant.getState().asked).toBeNull());
    expect(screen.getAllByText('Why is the database amber?')).toHaveLength(1);
  });

  it('suggestions run in one click, and only while they fit the design', async () => {
    useAssistant.setState({ threadId: THREAD });
    vi.stubGlobal(
      'fetch',
      fakeApi((r) =>
        r.path === `/api/advisor/threads/${THREAD}`
          ? reply({
              threadId: THREAD,
              projectId: PROJECT,
              messages: [
                {
                  ...message('assistant', { answer: say('Try these.') }),
                  suggestedScenarios: [
                    { kind: 'surge', multiplier: 3, mode: 'sustained' },
                    { kind: 'scaling', nodeId: 'gone' },
                    { kind: 'swap', nodeId: 'gw', target: 'loadBalancer.alb' },
                  ],
                },
              ],
            })
          : undefined,
      ).fetch,
    );
    const port = portOf();
    renderWithClient(<AdvisorChat port={port} doc={i1()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Try 3× traffic' }));
    expect(port.runScenario).toHaveBeenCalledWith({
      kind: 'surge',
      multiplier: 3,
      mode: 'sustained',
    });
    expect(
      screen.getByRole('button', { name: 'Swap API Gateway for a load balancer' }),
    ).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Scale/ })).toBeNull();
  });

  it('AIA-12 · an answer with sections shows headings and lists, and an older one a paragraph', () => {
    const { unmount } = renderWithClient(
      <Rendered
        answer={say(
          'Check first.\n\nSecurity\nTo check:\n• Redis: no limit.\n• No firewall.\n\nWhy:\n• It is open.',
        )}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Security', level: 4 })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 5 }).map((h) => h.textContent)).toEqual([
      'To check',
      'Why',
    ]);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Redis: no limit.',
      'No firewall.',
      'It is open.',
    ]);
    expect(screen.getByText('Redis:').tagName).toBe('STRONG');
    unmount();
    renderWithClient(<Rendered answer={say('It is busy. It still copes.')} />);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('It is busy. It still copes.')).toBeInTheDocument();
  });

  it('a question suggested elsewhere waits in the box until it is sent', async () => {
    const api = serve({ current: adviseJob({ status: 'running' }) });
    renderWithClient(<AdvisorChat port={portOf()} doc={i1()} />);
    act(() => suggestQuestion('How do I fix this in my design? It is open.'));
    const box = screen.getByRole('textbox', { name: 'Your question' });
    await waitFor(() => expect(box).toHaveValue('How do I fix this in my design? It is open.'));
    expect(api.calls('POST', '/api/jobs')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
  });

  it('AIA-12 · a refusal offers questions to ask, and a review its next steps', async () => {
    useAssistant.setState({ threadId: THREAD });
    const api = serve({ current: adviseJob({ status: 'running' }) }, (r) =>
      r.path === `/api/advisor/threads/${THREAD}`
        ? reply({
            threadId: THREAD,
            projectId: PROJECT,
            messages: [
              {
                ...message('assistant', { answer: say('I have not guessed.') }),
                suggestedQuestions: ['Is this design secure?'],
                suggestedActions: ['run_review', 'failure_tests'],
              },
            ],
          })
        : undefined,
    );
    const port = portOf();
    renderWithClient(<AdvisorChat port={port} doc={i1()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open failure tests' }));
    expect(port.openFailures).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Get an AI review' }));
    expect(useAssistant.getState().tab).toBe('review');
    await userEvent.click(screen.getByRole('button', { name: 'Is this design secure?' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      input: { question: 'Is this design secure?' },
    });
  });

  it('AIA-10 · an answer about an earlier design says so, and is asked again on request only', async () => {
    rememberThread(PROJECT, THREAD);
    const message = { threadId: THREAD, versionId: HEAD, createdAt: '2026-12-25T10:00:00Z' };
    const api = fakeApi((r) => {
      if (r.path === `/api/projects/${PROJECT}`) return reply({ project: { headVersionId: NEXT } });
      if (r.path === `/api/advisor/threads/${THREAD}`)
        return reply({
          threadId: THREAD,
          messages: [
            { ...message, messageId: 'msg_aaaaaaaaaaaaaaaa', role: 'user', question: 'Why slow?' },
            {
              ...message,
              messageId: 'msg_bbbbbbbbbbbbbbbb',
              role: 'assistant',
              answer: { segments: [{ kind: 'text', text: 'The database.' }], withheldCount: 0 },
            },
          ],
        });
      return r.method === 'POST'
        ? reply({ jobId: queuedJob.jobId, status: 'queued', eventsUrl: 'x' }, 202)
        : undefined;
    });
    vi.stubGlobal('fetch', api.fetch);
    renderWithClient(<AdvisorChat port={portOf()} doc={i1()} />);
    expect(await screen.findByText(/about an earlier version of the design/)).toBeInTheDocument();
    expect(api.calls('POST', '/api/jobs')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    expect(api.calls('POST', '/api/jobs')[0]!.body).toMatchObject({
      input: { kind: 'advise', question: 'Why slow?' },
    });
  });

  it('a question that fails can be edited and asked again', async () => {
    serve({
      current: adviseJob({
        status: 'blocked',
        error: { code: 'E_BUDGET_BLOCKED', message: 'The AI budget is used up.' },
      }),
    });
    useAssistant.setState({ asked: { jobId: queuedJob.jobId, question: 'What now?' } });
    renderWithClient(<AdvisorChat port={portOf()} doc={i1()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit and ask again' }));
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('What now?');
  });

  it('a viewer reads but cannot ask', () => {
    serve({ current: adviseJob() });
    renderWithClient(<AdvisorChat port={portOf({ canEdit: false })} doc={i1()} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull();
  });
});

describe('Requirements checklist (AIA-FR-20)', () => {
  const requirement: ConfirmedRequirement = {
    ...(requirementJson as ConfirmedRequirement),
    confirmed: false,
  };
  const show = (canEdit = true, answer: (r: FakeRequest) => FakeReply = () => reply({})) => {
    const api = fakeApi((r) => (r.method === 'PUT' ? answer(r) : undefined));
    vi.stubGlobal('fetch', api.fetch);
    renderWithClient(
      <RequirementsChecklist
        projectId={PROJECT}
        requirement={requirement}
        knowledge={previewBundle.knowledge}
        canEdit={canEdit}
      />,
    );
    return api;
  };
  const saved = (r: FakeRequest) =>
    reply({ requirement: { ...requirement, rev: 2 }, coverage: null, findings: [], sent: r.body });

  it('confirming sends the revision it was read from', async () => {
    const api = show(true, saved);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.requests.some((r) => r.method === 'PUT')).toBe(true));
    expect(api.requests.find((r) => r.method === 'PUT')!.body).toMatchObject({
      expectedRev: requirement.rev,
      confirmed: true,
      spec: { capabilities: requirement.spec.capabilities },
    });
  });

  it('an edit of an unconfirmed draft keeps it unconfirmed', async () => {
    const api = show(true, saved);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Checkout with payment' }));
    await waitFor(() => expect(api.requests.some((r) => r.method === 'PUT')).toBe(true));
    expect(api.requests.find((r) => r.method === 'PUT')!.body).toMatchObject({
      confirmed: false,
      spec: { capabilities: [] },
    });
  });

  it('someone else’s newer revision is explained, not overwritten', async () => {
    show(true, () => problem(409, 'E_STALE_REQUIREMENT', 'Stale'));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/Someone else changed the requirements/)).toBeInTheDocument();
  });

  it('a viewer sees the list without controls', () => {
    show(false);
    expect(screen.getByText('Checkout with payment')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove|Confirm/ })).toBeNull();
  });
});
