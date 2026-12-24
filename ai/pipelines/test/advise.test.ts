import {
  type AdvisorMessage,
  advisorMessageSchema,
  type AdvisorPlan,
  type ArchitectureDoc,
  type ClaimSet,
  hashCanonical,
  type JobContext,
  type LlmCallRequest,
  type LlmPort,
  type PipelineDeps,
  type RenderedAnswer,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { conceptCatalog } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import { historyData } from '../src/context/history.js';
import { createAdvisorPipeline } from '../src/index.js';
import { checkPlan, planInputs } from '../src/pipelines/plan.js';
import {
  bundles,
  draftHarness,
  draftJob,
  drive,
  knowledge,
  noPolicy,
  prompts,
  scenarioHarness,
  seed,
} from './helpers.js';

const pipeline = createAdvisorPipeline(prompts);
const VERSION = 'ver_aaaaaaaaaaaaaaaa';
const THREAD = 'thr_aaaaaaaaaaaaaaaa';
const i1 = seed('i1');
const concepts = conceptCatalog(knowledge);

type Data = Record<string, any>;
const dataOf = (request: LlmCallRequest<unknown>): Data =>
  JSON.parse(request.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length)) as Data;

/** Answers each task with what the test's functions make of the data the model would see. */
function model(answers: {
  plan: (data: Data, round: number) => unknown;
  answer?: (data: Data, round: number) => Partial<ClaimSet>;
  report?: (data: Data) => Partial<ClaimSet>;
}) {
  const requests: LlmCallRequest<unknown>[] = [];
  const count = new Map<string, number>();
  const llm: LlmPort = {
    async call(request) {
      requests.push(request);
      const round = (count.get(request.task) ?? 0) + 1;
      count.set(request.task, round);
      const data = dataOf(request);
      const claims = { claimIds: [], prosCons: [], notes: [] };
      const value =
        request.task === 'advisor_plan'
          ? answers.plan(data, round)
          : request.task === 'report'
            ? { ...claims, ...answers.report?.(data) }
            : { ...claims, ...answers.answer?.(data, round) };
      const meta = {
        origin: 'fixture',
        cached: false,
        attempt: round,
        usage: null,
        costMicroUsd: 0,
      } as const;
      const parsed = request.schema.safeParse(value);
      return parsed.success
        ? { ...meta, status: 'ok', value: parsed.data }
        : { ...meta, status: 'invalid', code: 'E_SCHEMA_INVALID' };
    },
  };
  return { llm, requests };
}
const note = (data: Data, text = 'The database keeps the order data.') => ({
  kind: 'explain' as const,
  text,
  factIds: [data['facts'][0].id] as [string],
});

async function advise(
  question: string,
  answers: Parameters<typeof model>[0],
  options: {
    doc?: ArchitectureDoc | null;
    job?: Partial<JobContext>;
    deps?: (deps: PipelineDeps) => void;
  } = {},
) {
  const doc = options.doc === undefined ? i1 : options.doc;
  const { llm, requests } = model(answers);
  const { deps } = draftHarness(llm);
  const scenarios = scenarioHarness(doc ?? i1);
  const messages: AdvisorMessage[] = [];
  const reports: unknown[] = [];
  const steps: Record<string, unknown> = {};
  deps.scenarios.run = scenarios.run;
  deps.engine.getRun = async (runId) => scenarios.runs.get(runId)!;
  deps.knowledge.conceptCatalog = () => concepts;
  deps.store.saveAdvisorMessage = async (message) => {
    const messageId = `msg_${'ab'[messages.length % 2]!.repeat(16)}`;
    messages.push(advisorMessageSchema.parse({ ...message, messageId }));
    return messageId;
  };
  deps.store.saveReport = async (report) => {
    reports.push(report);
    return 'rpt_aaaaaaaaaaaaaaaa';
  };
  deps.checkpoint.save = async (id, value) => void (steps[id] = value);
  options.deps?.(deps);
  const result = doc && evaluate({ doc }, bundles);
  const job = draftJob('', {
    kind: 'advise',
    input: { kind: 'advise', question, threadId: THREAD },
    baseVersionId: VERSION,
    baseline: result?.valid
      ? {
          input: { doc: doc! },
          inputHash: hashCanonical(doc),
          runId: scenarios.store({ doc: doc! }, result),
          inputOrigins: {},
          source: 'basis',
        }
      : null,
    ...options.job,
  });
  const done = await drive(pipeline, job, deps);
  const reply = messages.find((m) => m.role === 'assistant') as
    | (AdvisorMessage & { plan?: AdvisorPlan; toolResults?: { tool: string; ref: string }[] })
    | undefined;
  return { ...done, messages, reply, reports, requests, scenarios, steps, deps, job };
}
const plain = (answer: RenderedAnswer | undefined) =>
  (answer?.segments ?? [])
    .map((s) => (s.kind === 'text' ? s.text : s.kind === 'metric' ? s.display : ''))
    .join('');
const tasks = (requests: LlmCallRequest<unknown>[]) => requests.map((r) => r.task);

const known = (question = 'What if traffic grows 3×?', doc: ArchitectureDoc | null = i1) =>
  planInputs(
    question,
    doc,
    bundles,
    [{ claimId: 'c1', subject: 'db', metric: 'utilisation' }],
    concepts,
    noPolicy.locks,
  );
const codes = (plan: AdvisorPlan, inputs = known()) => {
  const checked = checkPlan(plan, inputs);
  return checked.ok ? [] : checked.issues.map((i) => i.code);
};
const surge = {
  tool: 'runSurge',
  multiplier: { kind: 'input', id: 'in-1' },
  mode: 'sustained',
} as const;

describe('AIA-08 whole-plan validation (T-23)', () => {
  it('offers only what this design supports', () => {
    const inputs = known();
    expect(inputs.inputs).toEqual({ 'in-1': 3 });
    expect(inputs.scalable).toEqual(expect.arrayContaining(['app', 'db']));
    expect(inputs.swaps).toEqual(
      expect.arrayContaining([
        { nodeId: 'db', target: 'nosql.dynamodb' },
        { nodeId: 'gw', target: 'loadBalancer.alb' },
        { edgeId: 'app__db', target: 'queueWorker' },
      ]),
    );
    for (const swap of inputs.swaps) {
      expect(codes({ intent: 'what_if', steps: [{ tool: 'swapComponent', ...swap }] })).toEqual([]);
    }
  });

  it.each<[string, AdvisorPlan, string]>([
    [
      'an unknown component',
      { intent: 'what_if', steps: [{ tool: 'compareScaling', nodeId: 'mainframe' }] },
      'unknown_entity',
    ],
    [
      'a swap the design does not have',
      {
        intent: 'recommend_fix',
        steps: [{ tool: 'swapComponent', nodeId: 'cache', target: 'nosql.dynamodb' }],
      },
      'unknown_swap',
    ],
    [
      'a multiplier the question does not give',
      { intent: 'what_if', steps: [{ ...surge, multiplier: { kind: 'input', id: 'in-9' } }] },
      'unknown_input',
    ],
    [
      'an unknown preset',
      {
        intent: 'what_if',
        steps: [{ ...surge, multiplier: { kind: 'preset', id: 'constructor' } }],
      },
      'unknown_input',
    ],
    [
      'a claim that was not issued',
      { intent: 'explain_metric', steps: [{ tool: 'explainMetric', claimId: 'c99' }] },
      'unknown_claim',
    ],
    [
      'an unknown card',
      { intent: 'concept', steps: [{ tool: 'getCards', cardIds: ['made-up'] }] },
      'unknown_card',
    ],
    [
      'a failure test',
      { intent: 'what_if', steps: [{ tool: 'simulate', presetId: 'az-loss' }] },
      'tool_not_allowed',
    ],
    ['a tool of another intent', { intent: 'explain_metric', steps: [surge] }, 'tool_not_allowed'],
    ['two loads', { intent: 'what_if', steps: [surge, surge] }, 'second_surge'],
    [
      'a comparison of nothing',
      { intent: 'compare_options', steps: [surge] },
      'nothing_to_compare',
    ],
  ])('%s rejects the plan', (_name, plan, code) => {
    expect(codes(plan)).toEqual([code]);
  });

  it('a fourth card is already refused by the schema', async () => {
    const cardIds = concepts.slice(0, 4).map((c) => c.cardId);
    const { reply, requests } = await advise('How do queues work?', {
      plan: () => ({ intent: 'concept', steps: [{ tool: 'getCards', cardIds }] }),
    });
    expect(tasks(requests)).toEqual(['advisor_plan', 'advisor_plan', 'advisor_plan']);
    expect(plain(reply?.answer)).toMatch(/nothing was run/);
  });

  it('a valid first step does not run when the second is invalid', async () => {
    const { outcome, scenarios, requests, reply, reports } = await advise(
      'What if traffic grows 3×?',
      {
        plan: () => ({
          intent: 'what_if',
          steps: [surge, { tool: 'compareScaling', nodeId: 'mainframe' }],
        }),
      },
    );
    expect(scenarios.requests).toEqual([]);
    expect(reports).toEqual([]);
    expect(tasks(requests)).toEqual(['advisor_plan', 'advisor_plan', 'advisor_plan']);
    expect(outcome).toMatchObject({ status: 'degraded', error: { code: 'E_PLAN_INVALID' } });
    expect(reply?.toolResults).toBeUndefined();
  });

  it('a repaired plan runs, and the repair names what is allowed', async () => {
    const { outcome, requests } = await advise('Would a bigger database help?', {
      plan: (_data, round) => ({
        intent: 'recommend_fix',
        steps: [{ tool: 'compareScaling', nodeId: round === 1 ? 'database' : 'db' }],
      }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    expect(outcome.status).toBe('succeeded');
    expect(requests[1]?.repair).toBe(true);
    expect(dataOf(requests[1]!)['repair'][0].allowed).toContain('db');
    expect(JSON.stringify(dataOf(requests[1]!)['repair'])).not.toContain('"database"');
  });
});

describe('AIA-08 answers', () => {
  it('B.2 · a comparison runs every option at one load and is answered by the decision report', async () => {
    const { outcome, scenarios, requests, reply, reports } = await advise(
      'Should we move the database to NoSQL for a 3× surge?',
      {
        plan: () => ({
          intent: 'compare_options',
          steps: [
            surge,
            { tool: 'compareScaling', nodeId: 'db' },
            { tool: 'swapComponent', edgeId: 'app__db', target: 'queueWorker' },
            { tool: 'swapComponent', nodeId: 'db', target: 'nosql.dynamodb' },
          ],
        }),
        report: (data) => ({
          prosCons: data['options'].flatMap((o: Data) =>
            (['pro', 'con'] as const).map((polarity) => ({
              optionId: o['optionId'],
              polarity,
              dimension: o['facts'][0].dimension,
              factIds: [o['facts'][0].factId],
              text: 'This follows from how the component works.',
            })),
          ),
        }),
      },
    );
    expect(outcome).toMatchObject({ status: 'succeeded', result: { type: 'advisor_message' } });
    expect(tasks(requests)).toEqual(['advisor_plan', 'report']);
    const load = { versionId: VERSION, surge: { multiplier: 3, mode: 'sustained' } };
    expect(scenarios.requests.map((r) => r.kind)).toEqual([
      'surge',
      'scaling',
      'swap',
      'swap',
      'compare',
    ]);
    // The surge starts from the saved design; everything else from that design at 3×, never from another option.
    expect(scenarios.requests[0]).toMatchObject({ basis: { versionId: VERSION } });
    expect(scenarios.requests.slice(1, 4)).toMatchObject([
      { basis: load },
      { basis: load },
      { basis: load },
    ]);
    expect(scenarios.requests[4]).toMatchObject({ target: load });
    expect(reports).toHaveLength(1);
    expect(reply?.toolResults?.at(-1)).toEqual({ tool: 'report', ref: 'rpt_aaaaaaaaaaaaaaaa' });
    expect(plain(reply?.answer)).toMatch(/^(No option meets every target|Recommended)/);
  });

  it('a what-if says what happened from the stored run, with every figure linked', async () => {
    const { outcome, scenarios, reply, requests } = await advise('What if traffic grows 3×?', {
      plan: () => ({ intent: 'what_if', steps: [surge] }),
      answer: (data) => ({
        claimIds: [data['evidence'][1].claims[0].claimId],
        notes: [note(data)],
      }),
    });
    expect(outcome.status).toBe('succeeded');
    expect(scenarios.requests).toHaveLength(1);
    const answer = reply!.answer!;
    expect(plain(answer)).toMatch(
      /^As traffic grows, PostgreSQL is the first part to reach its limit\. No option meets every target\. The closest is 3× resized\./,
    );
    for (const s of answer.segments)
      if (s.kind === 'metric') expect(s.links.length).toBeGreaterThan(0);
    const data = dataOf(requests[1]!);
    expect(JSON.stringify(data['evidence'])).not.toMatch(
      /"(?:value|operand|comparator|formula|runId)"/,
    );
    const ids = data['evidence'].flatMap((e: Data) => e['claims'].map((c: Data) => c['claimId']));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeLessThanOrEqual(60);
  });

  it('the load on screen applies to a question without one, and a stated load replaces it', async () => {
    const basis = { versionId: VERSION, surge: { multiplier: 5, mode: 'sustained' as const } };
    const scale = { tool: 'compareScaling', nodeId: 'db' } as const;
    const ask = (steps: unknown[]) =>
      advise(
        'Would a bigger database survive 3×?',
        { plan: () => ({ intent: 'what_if', steps }), answer: (d) => ({ notes: [note(d)] }) },
        { job: { basis } },
      );
    expect((await ask([scale])).scenarios.requests).toMatchObject([{ basis }]);
    expect((await ask([surge, scale])).scenarios.requests).toMatchObject([
      { kind: 'surge', basis: { versionId: VERSION }, spec: { multiplier: 3 } },
      { basis: { surge: { multiplier: 3 } } },
    ]);
  });

  it('the figure a question asks about is shown even when the model leaves it out', async () => {
    const { reply, requests } = await advise('Why is the database amber?', {
      plan: (data) => ({
        intent: 'explain_metric',
        steps: [
          {
            tool: 'explainMetric',
            claimId: data['claims'].find(
              (c: Data) => c['subject'] === 'db' && c['metric'] === 'utilisation',
            ).claimId,
          },
        ],
      }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    expect(plain(reply?.answer)).toMatch(/^PostgreSQL is in the Warning band, shown in amber/);
    expect(plain(reply?.answer)).toContain('utilisation is 80%');
    // B8-1: the facts about the asked component are there to cite.
    expect(dataOf(requests[1]!)['facts'].map((f: Data) => f['id'])).toContain(
      'rds-class-sets-capacity',
    );
  });

  it('B8-3 · code says why replicas do not fix a write-bound database, and states one decision', async () => {
    const { reply, requests } = await advise('Would read replicas fix the 3× bottleneck?', {
      plan: () => ({
        intent: 'what_if',
        steps: [surge, { tool: 'compareScaling', nodeId: 'db' }],
      }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    const text = plain(reply?.answer);
    expect(text).toContain('cannot fix: writes are bound to the primary.');
    expect(text.split('No option meets every target.')).toHaveLength(2);
    const scaling = dataOf(requests[1]!)['evidence'].find((e: Data) =>
      e['about'].startsWith('Sizes'),
    );
    const horizontal = scaling['options'].find((o: Data) => o['optionId'] === 'horizontal');
    expect(horizontal['findings']).toContain('cannot fix: writes are bound to the primary');
    expect(JSON.stringify(scaling['options'].map((o: Data) => o['findings']))).not.toMatch(/\d/);
  });

  it('says what breaks first and what costs most, whatever the model picks', async () => {
    const { reply, requests } = await advise('Which part will break first?', {
      plan: () => ({ intent: 'explain_metric', steps: [{ tool: 'getArchitecture' }] }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    const text = plain(reply?.answer);
    expect(text).toContain('As traffic grows, PostgreSQL is the first part to reach its limit.');
    expect(text).toContain(
      'The largest cost is API Gateway. API Gateway: monthly cost is $2,395.20.',
    );
    // The model is told, so it does not call it unknown.
    expect(dataOf(requests[1]!)['evidence'][0].stated).toContain('first part to reach its limit');
  });

  it('a figure the decision already stated is not repeated', async () => {
    const { reply } = await advise('What if we drop the gateway?', {
      plan: () => ({
        intent: 'what_if',
        steps: [{ tool: 'swapComponent', nodeId: 'gw', target: 'loadBalancer.alb' }],
      }),
      answer: (data) => ({
        claimIds: data['evidence'][1].claims.map((c: Data) => c['claimId']).slice(0, 40),
        notes: [note(data)],
      }),
    });
    const text = plain(reply?.answer);
    // The reference value: I1 behind an ALB only.
    expect(text).toMatch(/^Recommended: .*\$946\.14/);
    expect(text.split('$946.14')).toHaveLength(2);
    expect(text.split('saves $2,395.20')).toHaveLength(2);
  });

  it('a component the question names brings its facts, whatever the plan does', async () => {
    const { requests } = await advise('Do we need the API Gateway?', {
      plan: () => ({ intent: 'recommend_fix', steps: [{ tool: 'getArchitecture' }] }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    expect(dataOf(requests[1]!)['facts'].map((f: Data) => f['id'])).toEqual(
      expect.arrayContaining(['apigw-request-pricing', 'apigw-account-quota']),
    );
  });

  it('a catalogued card brings that card’s facts and nothing else, without a design', async () => {
    const card = knowledge.cards.find((c) => c.cardId === 'circuit-breaker')!;
    const { outcome, reply, requests, scenarios } = await advise(
      'Our payment provider sometimes hangs. What can we do?',
      {
        plan: () => ({
          intent: 'concept',
          steps: [{ tool: 'getCards', cardIds: ['circuit-breaker'] }],
        }),
        answer: (data) => ({
          notes: [note(data, 'Stop calling a provider that does not answer.')],
        }),
      },
      { doc: null },
    );
    expect(outcome.status).toBe('succeeded');
    const factIds = dataOf(requests[1]!)['facts'].map((f: Data) => f['id']);
    expect(factIds.sort()).toEqual(card.facts.map((f) => f.factId).sort());
    expect(dataOf(requests[1]!)['evidence']).toEqual([]);
    expect(scenarios.requests).toEqual([]);
    expect(reply?.answer?.segments.some((s) => s.kind === 'citation')).toBe(true);
  });

  it('the planner sees every approved card once', async () => {
    const { requests } = await advise('How do queues work?', {
      plan: () => ({ intent: 'out_of_scope', steps: [] }),
    });
    const ids = dataOf(requests[0]!)['cards'].map((c: Data) => c['cardId']);
    expect(ids.sort()).toEqual(knowledge.cards.map((c) => c.cardId).sort());
  });

  it('out of scope makes no tool and no second call', async () => {
    const { outcome, reply, requests, scenarios } = await advise(
      'What SLA does our payment provider guarantee?',
      { plan: () => ({ intent: 'out_of_scope', steps: [] }) },
    );
    expect(outcome.status).toBe('succeeded');
    expect(tasks(requests)).toEqual(['advisor_plan']);
    expect(scenarios.requests).toEqual([]);
    expect(plain(reply?.answer)).toMatch(/^I can only answer questions about this design/);
  });

  it('a design question without a valid design says so instead of guessing', async () => {
    const { outcome, reply, requests } = await advise(
      'What if traffic grows 3×?',
      { plan: () => ({ intent: 'what_if', steps: [surge] }) },
      { doc: null },
    );
    expect(outcome.status).toBe('succeeded');
    expect(tasks(requests)).toEqual(['advisor_plan']);
    expect(plain(reply?.answer)).toMatch(/needs a saved design/);
  });

  it('suggestions are code’s, for this design', async () => {
    const { reply } = await advise('What should I try next?', {
      plan: () => ({ intent: 'recommend_fix', steps: [{ tool: 'suggestScenarios' }] }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    expect(reply).toMatchObject({
      suggestedScenarios: [{ kind: 'surge', multiplier: 3 }, { kind: 'scaling' }, { kind: 'swap' }],
    });
    expect(plain(reply?.answer)).toMatch(/^This design does not meet every target\./);
  });

  it('an explanation that fails leaves the calculated results', async () => {
    const { outcome, reply } = await advise('What if traffic grows 3×?', {
      plan: () => ({ intent: 'what_if', steps: [surge] }),
      answer: () => ({
        notes: [{ kind: 'explain', text: 'It costs 5 dollars.', factIds: ['made-up'] }],
      }),
    });
    expect(outcome.status).toBe('degraded');
    expect(plain(reply?.answer)).toMatch(
      /No option meets every target.*AI explanation unavailable/,
    );
    expect(plain(reply?.answer)).not.toContain('5 dollars');
  });

  it('a retry after a crash returns the saved answer and asks nothing', async () => {
    const plan = () => ({ intent: 'out_of_scope', steps: [] });
    const first = await advise('What is the weather?', { plan });
    expect(first.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    const again = await advise(
      'What is the weather?',
      { plan },
      { job: { checkpoint: first.steps } },
    );
    expect(again.outcome).toEqual(first.outcome);
    expect([again.messages, again.requests]).toEqual([[], []]);
  });
});

describe('AIA-08 history', () => {
  const answer: RenderedAnswer = {
    origin: 'fixture',
    withheldClaims: 0,
    segments: [
      { kind: 'text', text: 'Monthly cost is ' },
      { kind: 'metric', claimId: 'c1', display: '$3,341.34', links: [] },
      { kind: 'text', text: '.' },
    ],
  };
  const message = (
    role: 'user' | 'assistant',
    change: Partial<AdvisorMessage>,
  ): AdvisorMessage => ({
    messageId: 'msg_aaaaaaaaaaaaaaaa',
    threadId: THREAD,
    versionId: VERSION,
    role,
    createdAt: '2026-12-25T00:00:00.000Z',
    ...change,
  });

  it('is the last six messages, and never carries an old figure', () => {
    const thread = Array.from({ length: 5 }, (_, i) => [
      message('user', { question: `Question ${i}` }),
      message('assistant', { answer }),
    ]).flat();
    const history = historyData(thread);
    expect(history).toHaveLength(6);
    expect(history[0]).toEqual({ role: 'user', text: 'Question 2' });
    expect(history[1]).toEqual({ role: 'assistant', text: 'Monthly cost is [figure].' });
  });

  it('reaches the planner only', async () => {
    const { requests } = await advise(
      'And at 3×?',
      {
        plan: () => ({ intent: 'what_if', steps: [surge] }),
        answer: (d) => ({ notes: [note(d)] }),
      },
      { job: { history: [message('user', { question: 'How much does it cost?' })] } },
    );
    expect(dataOf(requests[0]!)['history']).toHaveLength(1);
    expect(dataOf(requests[1]!)).not.toHaveProperty('history');
  });
});
