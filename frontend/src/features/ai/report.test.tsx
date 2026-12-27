import {
  type DecisionReportDetail,
  decisionReportDetailSchema,
  type Job,
  jobSchema,
  type RenderedAnswer,
  type ScenarioSet,
  scenarioSetSchema,
} from '@systemcraft/domain';
import queuedJson from '@systemcraft/domain/fixtures/api/job.queued.json' with { type: 'json' };
import surgeJson from '@systemcraft/domain/fixtures/api/scenario-set.surge-3x.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { patchedDoc } from '@systemcraft/scenarios';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInspector } from '@/features/results';
import {
  FakeEventSource,
  type FakeReply,
  fakeApi,
  type FakeRequest,
  problem,
  renderWithClient,
  reply,
} from '@/shared/testing';
import { bundles } from '@/workers/testing';
import { ReportDialog } from './ReportDialog';
import { useAssistant } from './store';
import { closeReport, openReport, openStoredReport, useReportTarget } from './reportStore';
import { reportText } from './reportText';

// AID-04 · the report view over the committed I1 surge set, with its runs computed by the real engine.

const set: ScenarioSet = scenarioSetSchema.parse(surgeJson);
const queued: Job = jobSchema.parse(queuedJson);
const REPORT = 'rpt_aaaaaaaaaaaaaaaa';
const COST = '/cost/totalMicroUsd';
const said = (text: string, factId = 'alb-rule-actions'): RenderedAnswer => ({
  origin: 'fixture',
  withheldClaims: 0,
  segments: [
    { kind: 'text', text },
    {
      kind: 'citation',
      factId,
      cardId: 'loadBalancer',
      sourceUrl: 'https://docs.aws.amazon.com/a',
    },
  ],
});
const saving = {
  kind: 'metric' as const,
  claimId: 'c9',
  display: '$7,125.60',
  links: [
    { runId: 'run_cccccccccccccccc', pointer: COST },
    { runId: 'run_dddddddddddddddd', pointer: COST },
  ],
};
const report = (over: Partial<DecisionReportDetail> = {}): DecisionReportDetail =>
  decisionReportDetailSchema.parse({
    reportId: REPORT,
    jobId: queued.jobId,
    scenarioSetId: set.scenarioSetId,
    question: 'How does the design cope with the surge?',
    options: set.options,
    comparison: set.comparison,
    prosCons: set.options.flatMap(({ optionId }) => [
      { optionId, dimension: 'resizeDowntime', polarity: 'pro', rendered: said(`Pro ${optionId}`) },
      { optionId, dimension: 'costStep', polarity: 'con', rendered: said(`Con ${optionId}`) },
    ]),
    narrative: {
      origin: 'fixture',
      withheldClaims: 0,
      segments: [
        { kind: 'text', text: 'No option meets every target. The next step saves ' },
        saving,
        { kind: 'text', text: '.' },
      ],
    },
    risks: [said('Keep the service stateless.', 'compute-stateless-design')],
    missingDimensions: [{ optionId: 'C', dimension: 'costStep' }],
    status: 'complete',
    versions: { engine: '0.12.0' },
    ...over,
  });

function runOf(runId: string) {
  const option = set.options.find((o) => o.runId === runId)!;
  const doc = patchedDoc(set.basis.input.doc, option.patch, bundles)!;
  const input = {
    doc,
    ...(option.kind === 'baseline'
      ? {}
      : { scenario: { kind: 'surge' as const, multiplier: 3, mode: 'sustained' as const } }),
  };
  return { runId, input, result: evaluate(input, bundles), durationMs: 1 };
}

const finished = (over: Partial<Job> = {}): Job =>
  jobSchema.parse({
    ...queued,
    kind: 'report',
    status: 'succeeded',
    origin: 'fixture',
    llmCostMicroUsd: 0,
    result: { type: 'report', id: REPORT },
    ...over,
  });

function show(
  shown: DecisionReportDetail,
  job = finished(),
  more: (r: FakeRequest) => FakeReply | undefined = () => undefined,
) {
  const api = fakeApi((r) => {
    const own = more(r);
    if (own) return own;
    if (r.method === 'POST' && r.path === '/api/jobs')
      return reply({ jobId: job.jobId, status: 'queued', eventsUrl: 'x' }, 202);
    if (r.path === `/api/jobs/${job.jobId}`) return reply(job);
    if (r.path === `/api/reports/${REPORT}`) return reply(shown);
    if (r.path === `/api/scenarios/${set.scenarioSetId}`) return reply(set);
    const run = /^\/api\/engine\/runs\/(run_\w+)$/.exec(r.path)?.[1];
    return run ? reply(runOf(run)) : undefined;
  });
  vi.stubGlobal('fetch', api.fetch);
  renderWithClient(<ReportDialog projectId={set.projectId} readOnly={false} />);
  return api;
}
const region = (name: string) => screen.findByRole('region', { name });
const target = () => useInspector.getState().target;

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.reset();
  useInspector.getState().close();
  // The workspace's settings are here, with its default effort.
  useAssistant.setState({ effort: 'medium', effortWorkspace: 'wsp_a', effortChosen: false });
});
afterEach(() => {
  cleanup();
  closeReport();
  useReportTarget.setState({ newest: {} });
  vi.unstubAllGlobals();
});

describe('AID-04 decision report', () => {
  it('AID-FR-05 · shows every section, and what nobody assessed', async () => {
    openStoredReport(REPORT);
    show(report());
    expect(await region('Decision')).toHaveTextContent('No option meets every target.');
    const options = await region('Options');
    expect(await within(options).findAllByText('Infeasible')).toHaveLength(3);
    const tradeOffs = await region('For and against');
    const next = 'Next step: replace API Gateway with an Application Load Balancer';
    await within(tradeOffs).findByRole('region', { name: next });
    expect(within(tradeOffs).getAllByRole('region')).toHaveLength(4);
    expect(within(tradeOffs).getByRole('region', { name: '3× resized' })).toHaveTextContent(
      'Not assessed: cost step',
    );
    expect(await region('Risks and what to do')).toHaveTextContent('Keep the service stateless.');
    expect(await region('What would change this decision')).toHaveTextContent(
      /3× resized breaks at .*Monthly cost: \$8,931\/mo misses the target of \$1,500/,
    );
    const cards = within(await region('Sources')).getByRole('list', { name: 'Knowledge cards' });
    expect(within(cards).getAllByRole('link')).toHaveLength(2);
    expect(screen.getByText(/^Price sources/)).toBeInTheDocument();
    const page = screen.getByRole('dialog');
    expect(page).toHaveTextContent(
      '1× compared with 3× sustained, 1,000 requests per second at 1×',
    );
    expect(page).toHaveTextContent('Engine-verified within model assumptions.');
    expect(await screen.findByText('Simulated')).toBeInTheDocument();
    expect(page).toHaveTextContent('AI charge');
  });

  it('AID-FR-06 · every figure opens its run, and a saving opens both runs', async () => {
    openStoredReport(REPORT);
    show(report());
    await region('What would change this decision');
    await within(await region('Options')).findAllByRole('button', { name: /slowest latency/ });
    await userEvent.click(screen.getByRole('button', { name: /^\$7,125\.60/ }));
    expect(target()).toMatchObject({
      runId: 'run_dddddddddddddddd',
      vsRunId: 'run_cccccccccccccccc',
    });
    const known = new Set(set.options.map((o) => o.runId));
    const figures = screen
      .getAllByRole('button')
      .filter((b) => /\d/.test(b.textContent ?? '') && !/^Source \d/.test(b.ariaLabel ?? ''));
    expect(figures.length).toBeGreaterThan(20);
    for (const figure of figures) {
      useInspector.getState().close();
      await userEvent.click(figure);
      const opened = target();
      expect(opened?.source, figure.textContent ?? '').toBe('run');
      expect(known).toContain(opened?.source === 'run' ? opened.runId : null);
    }
  });

  it('AID-FR-04 · a degraded report says so and still shows the decision; a new try is a new job', async () => {
    openReport(set);
    const api = show(
      report({ status: 'degraded', prosCons: [], risks: [] }),
      finished({ status: 'degraded' }),
    );
    expect(
      await screen.findByText('AI explanation unavailable — deterministic comparison shown'),
    ).toBeInTheDocument();
    expect(await region('Decision')).toHaveTextContent('The closest is 3× resized');
    expect(await within(await region('Options')).findAllByText('$8,931.36')).not.toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(2));
    const keys = api
      .calls('POST', '/api/jobs')
      .map((r) => (r.body as Job & { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(`report:${set.scenarioSetId}:medium`);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('a comparison is reported once: opening it again asks with the same key', async () => {
    openReport(set);
    const api = show(report());
    await region('Decision');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    openReport(set);
    await region('Decision');
    const keys = api
      .calls('POST', '/api/jobs')
      .map((r) => (r.body as { idempotencyKey: string }).idempotencyKey);
    expect(new Set(keys)).toEqual(new Set([`report:${set.scenarioSetId}:medium`]));
  });

  it('changing the AI effort while the dialog is open does not submit again', async () => {
    openReport(set);
    const api = show(report());
    await region('Decision');
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    useAssistant.setState({ effort: 'high' });
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls('POST', '/api/jobs')).toHaveLength(1);
  });

  it('"Try again" is a new attempt: it asks with the AI effort chosen by then', async () => {
    useAssistant.setState({ effort: 'medium' });
    openReport(set);
    const api = show(
      report({ status: 'degraded', prosCons: [], risks: [] }),
      finished({ status: 'degraded' }),
    );
    await region('Decision');
    useAssistant.setState({ effort: 'high' });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.calls('POST', '/api/jobs')).toHaveLength(2));
    const efforts = api
      .calls('POST', '/api/jobs')
      .map((r) => (r.body as { input: { effort: string } }).input.effort);
    expect(efforts).toEqual(['medium', 'high']);
  });

  it('a changed requirement makes a new report; a job without one gives its reason', async () => {
    openReport(set);
    let posts = 0;
    show(
      report(),
      finished({
        status: 'blocked',
        result: null,
        error: { code: 'E_BUDGET_BLOCKED', message: 'The AI budget is used up.' },
      }),
      (r) => {
        if (r.method !== 'POST') return undefined;
        posts += 1;
        return posts === 1 ? problem(409, 'E_IDEMPOTENCY_CONFLICT', 'Used') : undefined;
      },
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI budget is used up.');
    expect(posts).toBe(2);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  describe('one report is paid for once', () => {
    const keysOf = (api: ReturnType<typeof show>) =>
      api
        .calls('POST', '/api/jobs')
        .map((r) => (r.body as { idempotencyKey: string }).idempotencyKey);
    beforeEach(() => {
      configure({ reactStrictMode: true });
      useAssistant.setState({ effort: 'medium' });
    });
    afterEach(() => configure({ reactStrictMode: false }));
    /** The first key belongs to a report on the earlier requirement. */
    const conflict = (r: FakeRequest) =>
      r.method === 'POST' &&
      (r.body as { idempotencyKey: string }).idempotencyKey === `report:${set.scenarioSetId}:medium`
        ? problem(409, 'E_IDEMPOTENCY_CONFLICT', 'Used')
        : undefined;

    it('"Try again" uses one key, also when React runs its effects twice', async () => {
      openReport(set);
      const api = show(
        report({ status: 'degraded', prosCons: [], risks: [] }),
        finished({ status: 'degraded' }),
      );
      await region('Decision');
      const before = keysOf(api).length;
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(keysOf(api).length).toBeGreaterThan(before));
      await region('Decision');
      expect(new Set(keysOf(api).slice(before)).size).toBe(1);
    });

    it('after a changed requirement, opening it again finds the new report', async () => {
      openReport(set);
      const api = show(report(), finished(), conflict);
      await region('Decision');
      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      const before = keysOf(api).length;
      act(() => openReport(set));
      await waitFor(() => expect(keysOf(api).length).toBeGreaterThan(before));
      await region('Decision');
      await new Promise((r) => setTimeout(r, 20));
      const paid = keysOf(api).filter((key) => key !== `report:${set.scenarioSetId}:medium`);
      expect(new Set(paid).size).toBe(1);
    });
  });

  it('says when the design has changed since the comparison', async () => {
    openStoredReport(REPORT);
    show(report(), finished(), (r) =>
      r.path === `/api/projects/${set.projectId}`
        ? reply({ project: { headVersionId: 'ver_zzzzzzzzzzzzzzzz' } })
        : undefined,
    );
    expect(await screen.findByText(/This is about an earlier design/)).toBeInTheDocument();
  });

  it('AID-FR-07 · copies the text with its sources and origin, and offers it when copying is refused', async () => {
    const user = userEvent.setup();
    openStoredReport(REPORT);
    show(report());
    await region('What would change this decision');
    const written = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Copy report' }));
    const text = written.mock.calls[0]![0];
    expect(text).toContain('No option meets every target. The next step saves $7,125.60.');
    expect(text).toContain('+ resize downtime: Pro A [1]');
    expect(text).toContain('[2] Load balancer: https://docs.aws.amazon.com/a');
    expect(text).toContain('Text: Simulated AI.');
    expect(screen.queryByRole('textbox', { name: 'Report text' })).toBeNull();

    written.mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Copy report' }));
    expect(await screen.findByRole('textbox', { name: 'Report text' })).toHaveValue(text);
    expect(screen.getByRole('alert')).toHaveTextContent('did not allow copying');
  });

  it('the copied text holds nothing the report has not checked', () => {
    const extra = { ...report(), prompt: 'secret prompt', rawAnswer: 'raw model output' };
    const text = reportText(extra, set, (id) => id);
    expect(text).not.toMatch(/secret|raw model/);
  });
});
