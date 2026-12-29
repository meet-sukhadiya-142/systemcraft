import type { ProjectTraceRun, TraceResponse } from '@systemcraft/domain';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROJECT_ID,
  fakeApi,
  problem,
  projectTraces,
  prompt,
  renderWithClient,
  reply,
  trace,
} from '../testing';
import { PromptInspector } from './PromptInspector';
import { TraceList } from './TraceList';
import { TraceTimeline } from './TraceTimeline';

const TRACE_ID = trace.traceId;
const LLM_SPAN = 'spn_spanllmcall23456';
const PROMPT_PATH = `/api/traces/${TRACE_ID}/spans/${LLM_SPAN}/prompt`;

function serve(routes: Record<string, ReturnType<typeof reply>>) {
  const api = fakeApi((request) => routes[request.path]);
  vi.stubGlobal('fetch', api.fetch);
  return api;
}

afterEach(() => vi.unstubAllGlobals());

describe('JOB-06 trace list', () => {
  it('JOB-06: each run shows kind, status, duration, calls, tokens, ledger cost, engine runs and origin, and opens on select', async () => {
    const unknownCost: ProjectTraceRun = {
      ...projectTraces.runs[0]!,
      traceId: 'trc_tracelivecall234',
      jobId: 'job_tracelivecall234',
      kind: 'draft',
      status: 'running',
      durationMs: null,
      llmCalls: 2,
      tokensIn: 1200,
      tokensOut: 300,
      llmCostMicroUsd: null,
      origin: 'live',
    };
    const api = serve({
      [`/api/projects/${PROJECT_ID}/traces`]: reply({ runs: [unknownCost, ...projectTraces.runs] }),
    });
    const onSelect = vi.fn();
    renderWithClient(<TraceList projectId={PROJECT_ID} onSelect={onSelect} />);

    const review = await screen.findByRole('button', { name: /Design review/ });
    expect(review).toHaveTextContent('Succeeded');
    expect(review).toHaveTextContent('Simulated');
    expect(review).toHaveTextContent('Duration4 s');
    expect(review).toHaveTextContent('LLM calls1');
    expect(review).toHaveTextContent('Tokens0 in · 0 out');
    expect(review).toHaveTextContent('LLM cost$0.00');
    expect(review).toHaveTextContent('Engine runs1');

    const draft = screen.getByRole('button', { name: /AI draft/ });
    expect(draft).toHaveTextContent('LLM costunknown');
    expect(draft).toHaveTextContent('Durationin progress');
    expect(draft).toHaveTextContent('Live');
    expect(api.requests[0]!.query.get('limit')).toBe('50');

    await userEvent.click(review);
    expect(onSelect).toHaveBeenCalledWith(projectTraces.runs[0]);
  });

  it('AI-06: the token counts take a whole row and keep their full value in a tooltip', async () => {
    const big: ProjectTraceRun = { ...projectTraces.runs[0]!, tokensIn: 11600, tokensOut: 1960 };
    serve({ [`/api/projects/${PROJECT_ID}/traces`]: reply({ runs: [big] }) });
    renderWithClient(<TraceList projectId={PROJECT_ID} onSelect={vi.fn()} />);
    const run = await screen.findByRole('button', { name: /Design review/ });
    const tokens = within(run).getByText('11,600 in · 1,960 out');
    expect(tokens).toHaveAttribute('title', '11,600 in · 1,960 out');
    // The other figures share the row two by two; the tokens need the full width of the panel.
    expect(tokens.parentElement).toHaveClass('col-span-2');
  });
});

describe('JOB-08 trace timeline', () => {
  it('JOB-08: an abandoned span is marked, gaps show as text, and the LLM call shows model, tokens, charge, origin and prompt', async () => {
    const crashed: TraceResponse = {
      ...trace,
      spans: trace.spans.map((span) =>
        span.kind === 'engine' ? { ...span, status: 'abandoned', endedAt: null } : span,
      ),
      gaps: [{ kind: 'preview_spans_not_recorded', count: 12 }],
    };
    serve({ [`/api/traces/${TRACE_ID}`]: reply(crashed) });
    const onViewPrompt = vi.fn();
    renderWithClient(<TraceTimeline traceId={TRACE_ID} onViewPrompt={onViewPrompt} />);

    const spans = await screen.findByRole('list', { name: 'Spans' });
    const rows = within(spans).getAllByRole('listitem');
    expect(rows.map((row) => row.dataset.status)).toEqual(['ok', 'ok', 'abandoned']);
    expect(rows[2]).toHaveTextContent('Engine run');
    expect(rows[2]).toHaveTextContent('Abandoned');
    expect(rows[2]).toHaveTextContent(/never ended/);
    expect(screen.getByRole('note')).toHaveTextContent('12 preview evaluations not recorded');

    const llm = rows[1]!;
    expect(llm).toHaveTextContent('LLM call');
    expect(llm).toHaveTextContent('Modelfixture');
    expect(llm).toHaveTextContent('Simulated');
    expect(llm).toHaveTextContent('Tokensunknown in · unknown out');
    expect(llm).toHaveTextContent('Charge$0.00');
    expect(llm).toHaveTextContent('review@v1 · cccccccccccc');
    await userEvent.click(within(llm).getByRole('button', { name: 'View prompt: review' }));
    expect(onViewPrompt).toHaveBeenCalledWith(crashed.spans[1]);
  });
});

describe('JOB-08 prompt inspector', () => {
  it('JOB-08: shows the redacted messages as plain text with their roles, no manifest, and the expiry', async () => {
    const markup = '<img src=x onerror="alert(1)"> Review <b>this</b>';
    serve({
      [PROMPT_PATH]: reply({
        ...prompt,
        redactedMessages: [...prompt.redactedMessages, { role: 'user', text: markup }],
      }),
    });
    const { container } = renderWithClient(
      <PromptInspector traceId={TRACE_ID} spanId={LLM_SPAN} />,
    );
    expect(
      await screen.findByText('You review architecture findings. Cite only the issued facts.'),
    ).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getAllByText('User')).toHaveLength(2);
    expect(screen.getByText(markup)).toBeInTheDocument();
    expect(container.querySelector('img, b')).toBeNull();
    expect(screen.getByText('None')).toBeInTheDocument();
    expect(container.querySelector('time')).toHaveAttribute('dateTime', prompt.expiresAt);
  });

  it('JOB-NFR-06: a 404 shows “Prompt record not available (expired or not in this project)”', async () => {
    serve({ [PROMPT_PATH]: problem(404, 'E_NOT_FOUND', 'No such prompt record.') });
    renderWithClient(<PromptInspector traceId={TRACE_ID} spanId={LLM_SPAN} />);
    expect(
      await screen.findByText('Prompt record not available (expired or not in this project)'),
    ).toBeInTheDocument();
  });
});
