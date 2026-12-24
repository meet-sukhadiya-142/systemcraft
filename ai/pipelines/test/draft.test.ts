import {
  type ClarificationAnswers,
  clarificationSchema,
  type JobOutcome,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
  type PipelineEvent,
  type TopologyProposal,
} from '@systemcraft/domain';
import { evaluate, validate } from '@systemcraft/engine';
import { describe, expect, it } from 'vitest';
import { createDraftPipeline } from '../src/index.js';
import { bundles, draftHarness, draftJob, drive, fixtureLlm, prompts } from './helpers.js';

const pipeline = createDraftPipeline(prompts);
const FLASH = 'Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month';
const TEXT = {
  'flash-sale': FLASH,
  'b4-booking': 'Booking marketplace for $4,000 a month',
  'b5-pipeline': 'Data pipeline for $5,000 a month',
  'b6-saas': 'SaaS for $8,000 a month',
  i1: 'Web app at 1,000 RPS, 80% reads, 75% cache hit ratio, $1,500 a month',
} as const;
type Scenario = keyof typeof TEXT;
/** What a user would type for each input a graph needs. */
const TYPED: Record<string, number> = {
  'payments.checkout': 5000,
  'integration.third_party': 20,
  'billing.subscriptions': 100,
  'integration.webhooks': 500,
  'notifications.email': 6000,
  recordsPerFile: 10_000,
};

const questionOf = (outcome: JobOutcome) =>
  outcome.result?.type === 'clarification'
    ? clarificationSchema.parse(outcome.result.clarification)
    : null;

const answersTo = (outcome: JobOutcome): ClarificationAnswers => {
  const question = questionOf(outcome);
  if (!question) throw new Error('no question');
  return {
    clarificationId: question.clarificationId,
    sourceJobId: 'job_aaaaaaaaaaaaaaaa',
    textHash: question.textHash,
    items: question.items.map((item) => ({
      itemId: item.itemId,
      optionIndex: item.options.findIndex((o) => o.kind === 'typed'),
      value: TYPED[item.subject ?? item.field] ?? 1,
    })),
  };
};

/** The scenario from the first job to a proposal, answering what it asks. */
async function drafted(scenario: Scenario, llmOf = (port: LlmPort) => port) {
  let answers: ClarificationAnswers | undefined;
  for (let round = 1; round <= 3; round += 1) {
    const { llm, requests } = fixtureLlm(scenario);
    const harness = draftHarness(llmOf(llm));
    const job = draftJob(TEXT[scenario], answers ? { answers } : {});
    const done = await drive(pipeline, job, harness.deps);
    if (!questionOf(done.outcome)) return { ...done, ...harness, requests, round };
    expect(harness.proposals).toEqual([]);
    answers = answersTo(done.outcome);
  }
  throw new Error('still asking after three rounds');
}
const gates = (events: PipelineEvent[]) =>
  Object.fromEntries(
    events.flatMap((e) => (e.type === 'gate' ? [[e.data.gate, e.data] as const] : [])),
  );
/** Replaces the answer of one task. */
const answering =
  (task: string, answer: () => Promise<LlmCallResult<never>>) =>
  (port: LlmPort): LlmPort => ({
    call: <T>(request: LlmCallRequest<T>) =>
      request.task === task ? answer() : port.call(request),
  });
const status = (value: 'refused' | 'invalid' | 'blocked' | 'error', code: string) => async () => ({
  origin: 'fixture' as const,
  cached: false,
  attempt: 1,
  usage: null,
  costMicroUsd: 0,
  status: value,
  code,
});

describe('AIA-07 draft pipeline', () => {
  it('B.3 asks for the provider limits first, and proposes nothing until it has them', async () => {
    const { llm } = fixtureLlm('flash-sale');
    const harness = draftHarness(llm);
    const { outcome } = await drive(pipeline, draftJob(FLASH), harness.deps);
    expect(questionOf(outcome)).toMatchObject({
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
      items: [
        { itemId: 'missing_required:rateLimitRps:payments.checkout' },
        { itemId: 'missing_required:sendRatePerSec:notifications.email' },
      ],
    });
    expect([harness.proposals, harness.reports]).toEqual([[], []]);
  });

  it('B.3 lands an INFEASIBLE as-built proposal that names the gateway', async () => {
    const { outcome, events, proposals, reports } = await drafted('flash-sale');
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
    const result = evaluate({ doc: proposals[0]!.proposedVersionDoc }, bundles);
    if (!result.valid) throw new Error('invalid');
    expect(result.verdict.overall).toBe('INFEASIBLE');
    const { G3, G4 } = gates(events);
    expect(G3).toMatchObject({ status: 'warn' });
    expect(G3?.details.map((d) => d.message)).toContain('throughput at peak: gw misses its target');
    // Retries, breakers and idempotency come from the MUST rules, whatever the model cited.
    expect(G4).toMatchObject({ status: 'pass' });
    const text = reports[0]!.narrative.segments;
    expect(text[0]).toEqual({ kind: 'text', text: 'This draft does not meet every target.' });
    // Every figure is a metric with links, never text.
    expect(text.flatMap((s) => (s.kind === 'text' ? [s.text] : [])).join('')).not.toMatch(/\d/);
  });

  it.each(Object.keys(TEXT) as Scenario[])(
    'T-10 · %s ends as one valid, repeatable proposal with its origins and policy',
    async (scenario) => {
      const { outcome, proposals, requests } = await drafted(scenario);
      expect(outcome).toMatchObject({ status: 'succeeded', result: { type: 'report' } });
      // The booking design's first payment path breaks TR-04, so it is the one that needs a repair.
      expect(requests.map((r) => `${r.task}${r.repair ? ' repair' : ''}`)).toEqual([
        'extract',
        'topology',
        ...(scenario === 'b4-booking' ? ['topology repair'] : []),
        'draft_explain',
      ]);
      expect(proposals).toHaveLength(1);
      const [proposal] = proposals;
      const errors = validate({ doc: proposal!.proposedVersionDoc }, bundles).filter(
        (i) => i.severity === 'error',
      );
      expect(errors).toEqual([]);
      expect(proposal).toMatchObject({ versionOrigin: 'ai_draft', policy: { source: 'proposed' } });
      expect(proposal?.proposedRequirement?.traits.length).toBeGreaterThan(0);
      expect(proposal?.inputOrigins['/constraints/monthlyBudgetUsd']).toBe('draft');
      expect(proposal?.inputOrigins['/workload/payloadKB']).toBe('profile_default');
      expect((await drafted(scenario)).proposals).toEqual(proposals);
    },
    // Two full sizings of up to half a second each, on a machine that may be busy.
    60_000,
  );

  /** The flash sale whose payment queue is filled by a schedule instead of the checkout, as a live answer once did. */
  const unpaid = (port: LlmPort, repaired: boolean): LlmPort => {
    let first: unknown;
    return {
      call: <T>(request: LlmCallRequest<T>) => {
        if (request.task !== 'topology') return port.call(request);
        const broken = !request.repair || !repaired;
        const schema = {
          safeParse: (value: unknown) => {
            const answer = structuredClone(value) as TopologyProposal;
            if (broken) {
              const [client] = answer.nodes;
              answer.nodes.push(
                { ...client!, id: 'cron', type: 'scheduler', variant: 'scheduler.eventbridge' },
                { ...client!, id: 'jobs', type: 'worker', variant: 'worker.lambda' },
              );
              for (const edge of answer.edges) {
                if (edge.target === 'orderq') edge.source = 'jobs';
              }
              answer.edges.push({
                source: 'cron',
                target: 'jobs',
                mode: 'async',
                carries: 'writes',
                purpose: 'Runs jobs.',
              });
            }
            return request.schema.safeParse(answer);
          },
        };
        // The fixture has one answer; a repair gets the same one, broken again or not.
        if (request.repair && first) {
          const parsed = schema.safeParse(first);
          if (parsed.success) {
            return Promise.resolve({
              origin: 'fixture' as const,
              cached: false,
              attempt: 2,
              usage: null,
              costMicroUsd: 0,
              status: 'ok' as const,
              value: parsed.data,
            });
          }
        }
        return port.call({
          ...request,
          schema: {
            safeParse: (value) => {
              first = value;
              return schema.safeParse(value);
            },
          },
        });
      },
    };
  };
  const repairsOf = (requests: LlmCallRequest<unknown>[]) =>
    requests.filter((r) => r.task === 'topology').length;

  it('a payment no customer reaches goes back to the model, and the repaired design is used', async () => {
    const sent: LlmCallRequest<unknown>[] = [];
    const { outcome, events, proposals, reports } = await drafted('flash-sale', (port) => {
      const inner = unpaid(port, true);
      return { call: (request) => (sent.push(request), inner.call(request)) };
    });
    expect(outcome.status).toBe('succeeded');
    const repair = sent.find((r) => r.task === 'topology' && r.repair);
    expect(repair?.messages[1]?.content).toContain('no customer request leads to pay, only cron');
    expect(gates(events)['G1']?.status).toBe('repaired');
    expect(gates(events)['G4']?.status).toBe('pass');
    expect(proposals[0]?.proposedVersionDoc.nodes.some((n) => n.id === 'cron')).toBe(false);
    expect(JSON.stringify(reports[0]?.narrative)).not.toContain('Almost no customer traffic');
  });

  it('a gap that stays keeps the valid design, says so, and is not paid for a third time', async () => {
    const sent: LlmCallRequest<unknown>[] = [];
    const { outcome, events, proposals, reports } = await drafted('flash-sale', (port) => {
      sent.length = 0;
      const inner = unpaid(port, false);
      return { call: (request) => (sent.push(request), inner.call(request)) };
    });
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
    expect(repairsOf(sent)).toBe(2);
    expect(gates(events)['G4']?.details.map((d) => d.code)).toContain('payments.checkout');
    expect(gates(events)['G3']?.details.map((d) => d.code)).toContain('low_traffic');
    const text = reports[0]!.narrative.segments
      .flatMap((s) => (s.kind === 'text' ? [s.text] : []))
      .join('');
    expect(text).toMatch(/Almost no customer traffic reaches .*, so the real load and cost may be/);
  });

  it('a repair that is cut off does not cost the valid design it was to improve', async () => {
    const { outcome, proposals } = await drafted('flash-sale', (port) => {
      const inner = unpaid(port, false);
      return {
        call: (request) =>
          request.task === 'topology' && request.repair
            ? status('error', 'E_GATEWAY_UNAVAILABLE')()
            : inner.call(request),
      };
    });
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
  });

  it('no repair is started that the attempt has no time for', async () => {
    const { llm, requests } = fixtureLlm('b4-booking');
    const harness = draftHarness(llm);
    const soon = new Date(Date.now() + 10_000).toISOString();
    const asked = await drive(pipeline, draftJob(TEXT['b4-booking']), harness.deps);
    const job = draftJob(TEXT['b4-booking'], {
      answers: answersTo(asked.outcome),
      attemptDeadline: soon,
    });
    harness.deps.llm = fixtureLlm('b4-booking').llm;
    const { outcome, events } = await drive(pipeline, job, harness.deps);
    expect(outcome.status).toBe('succeeded');
    expect(gates(events)['G4']?.status).toBe('warn');
    expect(requests.some((r) => r.repair)).toBe(false);
    expect(harness.proposals).toHaveLength(1);
  });

  it('two budgets are a question, and no design is composed from them', async () => {
    const { llm, requests } = fixtureLlm('i1');
    const harness = draftHarness(llm);
    const text = 'Web app at 1,000 RPS, budget $1,500 a month, budget $2,500 a month';
    const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
    expect(questionOf(outcome)?.items.map((i) => i.itemId)).toContain('conflict:budgetUsd');
    expect(harness.proposals).toEqual([]);
    expect(requests.map((r) => r.task)).toEqual(['extract']);
  });

  it.each([
    ['refused', status('refused', 'E_REFUSED')],
    ['invalid', status('invalid', 'E_SCHEMA_INVALID')],
    ['failing', status('error', 'E_GATEWAY_UNAVAILABLE')],
    ['throwing', () => Promise.reject(new Error('lost'))],
  ])('AIA-FR-14 a %s explanation leaves exactly one applicable proposal', async (_name, answer) => {
    const { outcome, events, proposals, reports } = await drafted(
      'i1',
      answering('draft_explain', answer),
    );
    expect(outcome).toMatchObject({ status: 'degraded', result: { type: 'report' } });
    expect(proposals).toHaveLength(1);
    expect(events.filter((e) => e.type === 'partial_result').map((e) => e.data)).toMatchObject([
      { kind: 'proposal' },
      { kind: 'claims' },
    ]);
    // The verdict is code's, so it is still there.
    const shown = JSON.stringify(reports[0]?.narrative.segments);
    expect(shown).toContain('This draft does not meet every target.');
    expect(shown).toContain('AI explanation unavailable');
  });

  it('a slow explanation is given up when the job must wrap up', async () => {
    const { llm } = fixtureLlm('i1');
    const listeners = new Set<() => void>();
    const signal = {
      aborted: false,
      addEventListener: (_: 'abort', fn: () => void) => void listeners.add(fn),
      removeEventListener: (_: 'abort', fn: () => void) => void listeners.delete(fn),
    };
    const never = answering('draft_explain', () => {
      setTimeout(() => listeners.forEach((fn) => fn()), 5);
      return new Promise(() => {});
    });
    const harness = draftHarness(never(llm));
    const { outcome } = await drive(pipeline, draftJob(TEXT.i1, { signal }), harness.deps);
    expect(outcome.status).toBe('degraded');
    expect(harness.proposals).toHaveLength(1);
  });

  it('repairs are shared by the stages: one for the extraction leaves one for the graph', async () => {
    const { llm, requests } = fixtureLlm('edge-repair');
    const harness = draftHarness(answering('draft_explain', status('refused', 'E_REFUSED'))(llm));
    const text = 'Booking site with payments at 300 RPS for $900 a month';
    await drive(pipeline, draftJob(text), harness.deps);
    expect(requests.map((r) => `${r.task}${r.repair ? ' repair' : ''}`)).toEqual([
      'extract',
      'extract repair',
      'topology',
      'topology repair',
    ]);
    expect(harness.proposals).toHaveLength(1);
  });

  it('a label that is too long is trimmed instead of costing the design', async () => {
    const long = `${'Payment and booking service '.repeat(3)}end`;
    const { outcome, proposals, requests } = await drafted('i1', (port) => ({
      call: (request) =>
        port.call({
          ...request,
          schema: {
            safeParse: (value) => {
              const answer = structuredClone(value) as { nodes?: { label: string }[] };
              if (answer.nodes?.[0]) answer.nodes[0].label = long;
              return request.schema.safeParse(answer);
            },
          },
        }),
    }));
    expect(outcome.status).toBe('succeeded');
    expect(requests).toHaveLength(3);
    expect(proposals[0]?.proposedVersionDoc.nodes[0]?.label).toBe(long.slice(0, 60).trim());
  });

  it('a repair of a malformed answer says where it was wrong, not what it said', async () => {
    const { llm, requests } = fixtureLlm('edge-repair');
    const harness = draftHarness(answering('draft_explain', status('refused', 'E_REFUSED'))(llm));
    const text = 'Booking site with payments at 300 RPS for $900 a month';
    await drive(pipeline, draftJob(text), harness.deps);
    expect(requests[1]?.messages[1]?.content).toContain('"field":"/domain"');
  });

  it('a blocked call ends the job blocked, with a reason and no proposal', async () => {
    const { llm } = fixtureLlm('i1');
    const harness = draftHarness(answering('topology', status('blocked', 'E_BUDGET'))(llm));
    const { outcome } = await drive(pipeline, draftJob(TEXT.i1), harness.deps);
    expect(outcome).toMatchObject({ status: 'blocked', error: { code: 'E_BUDGET' } });
    expect(harness.proposals).toEqual([]);
  });

  it('every component the model may pick comes with evidence to cite', async () => {
    const { requests } = await drafted('i1');
    const topology = requests.find((r) => r.task === 'topology')!;
    const data: {
      components: { variant: string; type: string }[];
      facts: { id: string; variants: string | string[] }[];
    } = JSON.parse(topology.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length));
    for (const type of ['client', 'loadBalancer', 'worker', 'queue', 'rdbms', 'external']) {
      const variants = data.components.filter((c) => c.type === type).map((c) => c.variant);
      expect(variants.length).toBeGreaterThan(0);
    }
    expect(data.facts.map((f) => f.id)).toEqual(
      expect.arrayContaining(['alb-layer7-routing', 'worker-visibility-timeout', 'sqs-decouple']),
    );
  });
});
