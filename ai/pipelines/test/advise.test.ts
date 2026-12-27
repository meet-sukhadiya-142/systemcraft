import {
  type AdvisorMessage,
  advisorMessageSchema,
  type AdvisorPlan,
  type AdvisorStep,
  type ArchitectureDoc,
  type ClaimSet,
  hashCanonical,
  type JobContext,
  type LlmCallRequest,
  type LlmPort,
  type PipelineDeps,
  type RenderedAnswer,
  type RenderedSegment,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { conceptCatalog } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import { sentencesOf } from '../src/claims/layout.js';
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
  searchHarness,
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
    /** Runs the real search for `findCheaper`, stopped after this many steps when given. */
    search?: { stopAfter?: number };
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
  if (doc && options.search) {
    searchHarness(deps, scenarios, doc, noPolicy, options.search);
    deps.engine.run = async (input) => {
      const run = evaluate(input, bundles);
      if (!run.valid) return { ok: false, issues: run.issues };
      const { inputHash, resultHash } = run;
      const runId = scenarios.store(input, run);
      return { ok: true, run: { runId, inputHash, resultHash, result: run } };
    };
  }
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
/** The answer as running text, for what it says rather than how it is laid out. */
const flowing = (answer: RenderedAnswer | undefined) =>
  plain(answer)
    .replace(/\n+[A-Z][\w ]+:(?=\n)/g, '')
    .replace(/\n+(?:• )?/g, ' ');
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
    expect(flowing(answer)).toMatch(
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
    const text = flowing(reply?.answer);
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
    const text = flowing(reply?.answer);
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
    expect(plain(reply?.answer)).toMatch(/^I have no checked information that answers this/);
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
    expect(plain(reply?.answer)).toContain('• This design does not meet every target.');
  });

  it('an explanation that fails leaves the calculated results', async () => {
    const { outcome, reply } = await advise('What if traffic grows 3×?', {
      plan: () => ({ intent: 'what_if', steps: [surge] }),
      answer: () => ({
        notes: [{ kind: 'explain', text: 'It costs 5 dollars.', factIds: ['made-up'] }],
      }),
    });
    expect(outcome.status).toBe('degraded');
    expect(flowing(reply?.answer)).toMatch(
      /No option meets every target.*AI explanation unavailable/,
    );
    expect(flowing(reply?.answer)).not.toContain('5 dollars');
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

describe('A3 a failed check is never left out', () => {
  // B.5 at its peak: the stream takes 416.67% of what it can, and the bill is over budget. Latency is fine.
  const b5 = seed('b5');
  const MISSED = 'Targets this design misses:';
  const claimOf = (data: Data, subject: string, metric: string) =>
    data['claims'].find((c: Data) => c['subject'] === subject && c['metric'] === metric).claimId;
  const explaining = (subject: string, metric: string) => ({
    plan: (data: Data) => ({
      intent: 'explain_metric',
      steps: [{ tool: 'explainMetric', claimId: claimOf(data, subject, metric) }],
    }),
  });
  const silent = {
    answer: () => ({
      notes: [{ kind: 'explain' as const, text: 'It is 5.', factIds: ['x'] as [string] }],
    }),
  };
  const works = { answer: (data: Data) => ({ notes: [note(data)] }) };

  it.each([
    ['with the AI text', works, 'succeeded'],
    ['without it', silent, 'degraded'],
  ] as const)(
    'a question about the targets starts with the verdict, %s',
    async (_, answer, status) => {
      const { outcome, reply, requests } = await advise(
        'Does this design meet its targets?',
        // The planner picks a figure that passes.
        { ...explaining('design', 'e2eMs'), ...answer },
        { doc: b5 },
      );
      expect(outcome.status).toBe(status);
      const text = flowing(reply?.answer);
      expect(text).toMatch(/^This design does not meet every target\./);
      expect(text).toMatch(/at the peak is 416\.67%, which violates the target of 95%/);
      expect(text).toMatch(
        /Monthly cost is \$17,837\.01, which violates the target of \$5,000\.00/,
      );
      expect(text).toContain('The overloaded part is Event stream.');
      expect(text).not.toContain(MISSED);
      // The model is told as well, so it cannot say the opposite.
      expect(dataOf(requests[1]!)['evidence'][0].stated).toContain('does not meet every target');
    },
  );

  it('a design that meets them all is said to', async () => {
    const doc = { ...i1, constraints: { ...i1.constraints, monthlyBudgetUsd: 5000 } };
    const { reply } = await advise(
      'Does it meet its targets?',
      { ...explaining('design', 'monthlyCost'), ...works },
      { doc },
    );
    expect(plain(reply?.answer)).toMatch(/^This design meets every target the engine checks\./);
    expect(plain(reply?.answer)).not.toContain(MISSED);
  });

  it.each([
    ['with the AI text', works],
    ['without it', silent],
  ] as const)('any other answer comes first and lists what it left out, %s', async (_, answer) => {
    const { reply, requests } = await advise(
      'How busy is the enricher?',
      { ...explaining('enrich', 'utilisation'), ...answer },
      { doc: b5 },
    );
    const text = plain(reply?.answer);
    expect(text).toMatch(/^Enricher /);
    const listed = text.slice(text.indexOf(MISSED));
    expect(text).toContain(MISSED);
    expect(listed).toContain('416.67%');
    expect(listed).toContain('$17,837.01');
    expect(listed).toContain('The overloaded part is Event stream.');
    // Before what the model adds, so it is not read as advice.
    const why = text.indexOf('Why:');
    if (why >= 0) expect(text.indexOf(MISSED)).toBeLessThan(why);
    expect(dataOf(requests[1]!)['evidence'][0].stated).toContain('Targets this design misses');
  });

  it('a miss the answer is about is not listed again', async () => {
    const { reply } = await advise('Why is it over budget?', {
      ...explaining('design', 'budget'),
      ...works,
    });
    expect(plain(reply?.answer)).not.toContain(MISSED);
  });

  it('a what-if says what the design misses before the change, too', async () => {
    const { reply } = await advise(
      'What if traffic grows 3×?',
      { plan: () => ({ intent: 'what_if', steps: [surge] }), ...silent },
      { doc: b5 },
    );
    expect(plain(reply?.answer)).toContain(MISSED);
    expect(plain(reply?.answer)).toContain('416.67%');
  });

  it('nothing is listed for a design that misses nothing', async () => {
    const doc = { ...i1, constraints: { ...i1.constraints, monthlyBudgetUsd: 5000 } };
    const { reply } = await advise(
      'Why is the database amber?',
      { ...explaining('db', 'utilisation'), ...works },
      { doc },
    );
    expect(plain(reply?.answer)).not.toContain(MISSED);
  });

  it('a review asked about the targets opens with them, not with a note', async () => {
    const { reply } = await advise(
      'Does it meet its targets and is it reliable?',
      {
        plan: () => ({
          intent: 'review_design',
          steps: [{ tool: 'reviewDesign', topics: ['reliability'] }],
        }),
        ...works,
      },
      { doc: b5 },
    );
    expect(plain(reply?.answer)).toMatch(/^This design does not meet every target\./);
  });
});

describe('A4 the state of a part is judged by the rule of the design', () => {
  const asking = (nodeId: string) => ({
    plan: (data: Data) => ({
      intent: 'explain_metric',
      steps: [
        {
          tool: 'explainMetric',
          claimId: data['claims'].find(
            (c: Data) => c['subject'] === nodeId && c['metric'] === 'utilisation',
          ).claimId,
        },
      ],
    }),
    answer: (data: Data) => ({ notes: [note(data)] }),
  });
  const healthy = {
    ...i1,
    constraints: { ...i1.constraints, monthlyBudgetUsd: 5000, feasibilityMode: 'healthy_only' },
  } as ArchitectureDoc;

  it('amber copes where only Critical is a miss', async () => {
    const { reply } = await advise('Why is the database amber?', asking('db'));
    expect(plain(reply?.answer)).toMatch(/^PostgreSQL is in the Warning band.*it still copes/);
  });

  it('amber breaks the rule where every part has to be healthy', async () => {
    const { reply, requests } = await advise('Why is the database amber?', asking('db'), {
      doc: healthy,
    });
    const text = plain(reply?.answer);
    expect(text).toMatch(/^PostgreSQL is in the Warning band, shown in amber/);
    expect(text).not.toContain('still copes');
    expect(text).toContain('this design asks every part to stay healthy');
    // The model hears the same.
    expect(dataOf(requests[1]!)['evidence'][0].stated).toContain('asks every part to stay healthy');
  });

  it.each(['What breaks the healthy rule?', 'Does it meet its targets?'])(
    '%s names every part that is not healthy, and calls none of them overloaded',
    async (question) => {
      const { reply } = await advise(question, asking('app'), { doc: healthy });
      const text = flowing(reply?.answer);
      expect(text).toMatch(/^This design does not meet every target\./);
      expect(text).toContain(
        'Not healthy, although this design asks every part to be: PostgreSQL.',
      );
      expect(text).not.toContain('overloaded');
    },
  );

  describe('a worker that falls behind', () => {
    // B.5 with one small function on a stream that can take the load: its own load never shows more than 95%.
    const slow = (change: (doc: ArchitectureDoc) => void = () => undefined) => {
      const doc = structuredClone(seed('b5'));
      Object.assign(doc.nodes.find((n) => n.id === 'stream')!.config, { shards: 60 });
      Object.assign(doc.nodes.find((n) => n.id === 'enrich')!.config, { durationMs: 60_000 });
      change(doc);
      return doc;
    };

    it('does not cope, however full its band looks', async () => {
      const { reply } = await advise(
        'Which consumer is falling behind, and how far?',
        asking('enrich'),
        {
          doc: slow(),
        },
      );
      const text = plain(reply?.answer);
      expect(text).not.toContain('still copes');
      expect(text).toMatch(/^Enricher cannot keep up with Event stream/);
      expect(text).toMatch(/Event stream: backlog at the peak is [\d,]+ messages\./);
    });

    it('is named when the question lands on the stream it reads', async () => {
      const { reply, requests } = await advise(
        'Which consumer is falling behind, and how far?',
        {
          plan: (data) => ({
            intent: 'explain_metric',
            steps: [
              {
                tool: 'explainMetric',
                claimId: data['claims'].find(
                  (c: Data) => c['subject'] === 'stream' && c['metric'] === 'backlog',
                ).claimId,
              },
            ],
          }),
          answer: (data) => ({ notes: [note(data)] }),
        },
        { doc: slow() },
      );
      const text = plain(reply?.answer);
      expect(text).toContain('Enricher cannot keep up with Event stream');
      expect(text.split('cannot keep up')).toHaveLength(2);
      expect(text).toMatch(/longest wait at the peak is/);
      expect(dataOf(requests[1]!)['evidence'][0].stated).toContain('Enricher cannot keep up');
    });

    it('one that keeps up is described by its band', async () => {
      const { reply } = await advise('How busy is the enricher?', asking('enrich'), {
        doc: slow((doc) =>
          Object.assign(doc.nodes.find((n) => n.id === 'enrich')!.config, { durationMs: 100 }),
        ),
      });
      expect(plain(reply?.answer)).not.toContain('keep up');
    });
  });
});

describe('A7 a cheaper design says what to change', { timeout: 60_000 }, () => {
  const cheaper = {
    plan: () => ({ intent: 'recommend_fix', steps: [{ tool: 'findCheaper' }] }),
    answer: (data: Data) => ({ notes: [note(data)] }),
  };
  const QUESTION = 'What is the smallest change that would meet the budget?';

  it('in the first sentences: the parts it replaces, and each size before and after', async () => {
    const { reply, requests } = await advise(QUESTION, cheaper, { search: {} });
    const text = plain(reply?.answer);
    const [lead = ''] = text.split('\n\n');
    expect(lead).toMatch(/^The search found a design that meets every target and costs less/);
    expect(lead).toContain('It would replace API Gateway with an Application Load Balancer');
    // Sizes are settings of the two designs, read from them.
    expect(lead).toMatch(/run App service on \d+ × compute\.\w+ instead of \d+ × compute\.\w+/);
    expect(flowing(reply?.answer)).toContain('It is the cheapest one among the changes it covers.');
    // The model builds on it instead of guessing which change was meant.
    const { stated } = dataOf(requests[1]!)['evidence'].find((e: Data) =>
      e['about'].startsWith('Search'),
    );
    expect(stated).toContain('replace API Gateway');
  });

  it('and which part of it is enough on its own, checked by the engine', async () => {
    const { reply } = await advise(QUESTION, cheaper, { search: {} });
    const text = flowing(reply?.answer);
    // The reference value: I1 behind an ALB only.
    expect(text).toContain(
      'The smallest part of it that is enough: replace API Gateway with an Application Load Balancer, and keep every size.',
    );
    expect(text).toMatch(/Only the smallest part: monthly cost is \$946\.14/);
  });

  it('claims no smaller part when it takes the whole change', async () => {
    // $900 is met with the smaller sizes ($729.40), not by the gateway alone ($946.14).
    const doc = { ...i1, constraints: { ...i1.constraints, monthlyBudgetUsd: 900 } };
    const { reply } = await advise(QUESTION, cheaper, { doc, search: {} });
    expect(plain(reply?.answer)).toContain('It would replace API Gateway');
    expect(plain(reply?.answer)).not.toContain('smallest part');
  });

  it('the model hears the change without its counts, which it may not repeat', async () => {
    const { requests } = await advise(QUESTION, cheaper, { search: {} });
    const { stated } = dataOf(requests[1]!)['evidence'].find((e: Data) =>
      e['about'].startsWith('Search'),
    );
    expect(stated).toContain('run App service on compute.');
    expect(stated).not.toMatch(/\d+ ×/);
  });

  it('a usable answer is kept when its correction runs out of time', async () => {
    let stop = () => {};
    const { outcome, reply } = await advise(
      QUESTION,
      {
        ...cheaper,
        answer: (data, round) => {
          // The second round is the correction: the job has to wrap up while it is under way.
          if (round > 1) stop();
          return { notes: [note(data), { ...note(data), text: 'It saves 5 dollars.' }] };
        },
      },
      {
        search: {},
        job: {
          signal: {
            aborted: false,
            addEventListener: (_: string, run: () => void) => void (stop = run),
            removeEventListener: () => {},
          } as unknown as JobContext['signal'],
        },
      },
    );
    expect(plain(reply?.answer)).toContain('The database keeps the order data.');
    expect(plain(reply?.answer)).not.toContain('5 dollars');
    expect(outcome.status).toBe('succeeded');
  });

  it('also without the AI text', async () => {
    const { outcome, reply } = await advise(
      QUESTION,
      { ...cheaper, answer: () => ({ notes: [] }) },
      { search: {} },
    );
    expect(outcome.status).toBe('degraded');
    expect(plain(reply?.answer)).toContain('It would replace API Gateway');
  });

  it('a search that stopped early says what its best design changes', async () => {
    const { reply } = await advise(QUESTION, cheaper, { search: { stopAfter: 1 } });
    const text = flowing(reply?.answer);
    expect(text).toMatch(/^The search stopped early/);
    if (text.includes('The best design it had checked')) expect(text).toContain('It would ');
  });

  it('says nothing about changes when there are none', async () => {
    const doc = { ...i1, constraints: { ...i1.constraints, monthlyBudgetUsd: 1 } };
    const { reply } = await advise(QUESTION, cheaper, { doc, search: {} });
    const text = plain(reply?.answer);
    expect(text).toContain('No design among the changes the search covers meets every target.');
    expect(text).not.toContain('It would ');
  });

  describe('a busy key', () => {
    // B.3's stock table: one famous item takes most of the traffic, more than one partition serves.
    const busy = (() => {
      const doc = structuredClone(seed('b3'));
      doc.nodes.find((n) => n.id === 'stock')!.config['hotKeyShare'] = 0.9;
      return doc;
    })();
    const CURE = /Stock table has one key that takes more than a single partition can serve/;

    it('is named as what no size fixes, with its cure, when a cheaper design is asked for', async () => {
      const { reply } = await advise(QUESTION, cheaper, { doc: busy, search: { stopAfter: 1 } });
      const text = plain(reply?.answer);
      expect(text).toMatch(CURE);
      expect(text).toContain('split that key over several partition keys');
      expect(text.match(new RegExp(CURE, 'g'))).toHaveLength(1);
    });

    it('and when the question is about the targets', async () => {
      const { reply } = await advise(
        'Does it meet its targets?',
        {
          plan: () => ({ intent: 'explain_metric', steps: [{ tool: 'getArchitecture' }] }),
          answer: (data) => ({ notes: [note(data)] }),
        },
        { doc: busy },
      );
      expect(plain(reply?.answer)).toMatch(CURE);
    });

    it('is not mentioned while the partition copes', async () => {
      const doc = structuredClone(busy);
      doc.nodes.find((n) => n.id === 'stock')!.config['hotKeyShare'] = 0.0001;
      const { reply } = await advise(QUESTION, cheaper, { doc, search: { stopAfter: 1 } });
      expect(plain(reply?.answer)).not.toMatch(/partition can serve/);
    });
  });
});

describe('AIA-12 describing the design', () => {
  const describeIt = (nodeIds: string[], question = 'what db is used in this?') =>
    advise(question, {
      plan: () => ({
        intent: 'describe_design',
        steps: [{ tool: 'describeComponents', nodeIds }],
      }),
    });

  it('"what db is used in this?" is answered from the design, with one call', async () => {
    const { outcome, reply, requests, scenarios } = await describeIt(['db']);
    expect(outcome.status).toBe('succeeded');
    expect(tasks(requests)).toEqual(['advisor_plan']);
    expect(scenarios.requests).toEqual([]);
    expect(plain(reply?.answer)).toBe(
      'PostgreSQL: RDS (PostgreSQL), size sql.small, in one availability zone, 100 GB of storage. It receives reads from Redis cache and writes from App service.',
    );
  });

  it.each(['Does it meet its targets?', 'Is it feasible?'])(
    'A3 · %s gets the verdict, not a list of parts, also when the plan only describes',
    async (question) => {
      const { reply, requests } = await describeIt(['db'], question);
      expect(tasks(requests)).toEqual(['advisor_plan']);
      const text = plain(reply?.answer);
      expect(text).toMatch(/does not meet every target/);
      expect(text).toMatch(/monthly cost is .+ which violates the target/i);
      expect(text).not.toContain('RDS');
    },
  );

  it('why it is too slow names the outside services, and that they are asked in turn', async () => {
    const doc = seed('i1');
    doc.constraints.maxLatencyMs = 300;
    const app = doc.nodes.find((n) => n.id === 'app')!;
    app.policies = { ...app.policies, syncCalls: 'sequential' };
    for (const [id, label, ms] of [
      ['credit', 'Credit bureau', 450],
      ['fraud', 'Fraud check', 350],
    ] as const) {
      doc.nodes.push({ ...structuredClone(app), id, label, standsFor: 'third_party' });
      const added = doc.nodes.at(-1)!;
      delete added.policies;
      added.config['ioOverheadMs'] = ms;
      doc.edges.push({
        id: `app__${id}`,
        source: 'app',
        target: id,
        mode: 'sync',
        carries: 'both',
        share: { read: 1, write: 1 },
      });
    }
    const { reply } = await advise(
      'Why is it too slow?',
      {
        plan: (data) => ({
          intent: 'explain_metric',
          steps: [
            {
              tool: 'explainMetric',
              claimId: data['claims'].find(
                (c: Data) => c['metric'] === 'e2eLatency' || /atency/.test(c['metric']),
              ).claimId,
            },
          ],
        }),
      },
      { doc },
    );
    expect(plain(reply?.answer)).toMatch(
      /^Most of the time is spent waiting for Credit bureau and Fraud check, which are run by other companies and asked one after another\. More servers do not make them faster\./,
    );
  });

  it('several components get a line each; an unknown one is sent back with the real IDs', async () => {
    expect(plain((await describeIt(['app', 'cache'])).reply?.answer).split('\n')).toEqual([
      expect.stringMatching(/^• App service: ECS \(Fargate\), size compute\.medium, 4 instances\./),
      expect.stringMatching(/^• Redis cache: ElastiCache \(Redis\).*75% of reads served from it/),
    ]);
    const plan: AdvisorPlan = {
      intent: 'describe_design',
      steps: [{ tool: 'describeComponents', nodeIds: ['postgres'] }],
    };
    expect(codes(plan)).toEqual(['unknown_entity']);
  });

  it('the whole design lists every component with its technology, stand-ins by what they stand for', async () => {
    for (const id of ['i1', 'b3', 'b4', 'b5', 'b6'] as const) {
      const doc = seed(id);
      const { reply } = await advise(
        'What components does this design use?',
        { plan: () => ({ intent: 'describe_design', steps: [{ tool: 'getArchitecture' }] }) },
        { doc },
      );
      const text = plain(reply?.answer);
      expect(text).toContain(`This design has ${doc.nodes.length} components`);
      for (const n of doc.nodes) expect(text, `${id} ${n.label}`).toContain(n.label);
      expect(text).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('a figure asked for beside it is linked to its run', async () => {
    const { reply } = await advise('Which database is it and how busy is it?', {
      plan: (data) => ({
        intent: 'describe_design',
        steps: [
          { tool: 'describeComponents', nodeIds: ['db'] },
          {
            tool: 'explainMetric',
            claimId: data['claims'].find(
              (c: Data) => c['subject'] === 'db' && c['metric'] === 'utilisation',
            ).claimId,
          },
        ],
      }),
    });
    expect(plain(reply?.answer)).toContain('PostgreSQL: utilisation is 80%');
    expect(reply?.answer?.segments.some((s) => s.kind === 'metric' && s.links.length > 0)).toBe(
      true,
    );
  });

  it.each<[AdvisorPlan, string]>([
    [
      { intent: 'describe_design', steps: [{ tool: 'explainMetric', claimId: 'c1' }] },
      'nothing_to_describe',
    ],
    [
      { intent: 'review_design', steps: [{ tool: 'describeComponents', nodeIds: ['db'] }] },
      'nothing_to_review',
    ],
    [{ intent: 'review_design', steps: [surge] }, 'tool_not_allowed'],
  ])('an incomplete plan is refused: %j', (plan, code) => {
    expect(codes(plan)).toEqual([code]);
  });
});

describe('AIA-12 reviewing the design', () => {
  type Topic = 'security' | 'reliability' | 'data_safety' | 'tenant_isolation' | 'operations';
  const reviewIt = (topics: Topic[], options: Parameters<typeof advise>[2] = {}) =>
    advise(
      'Is this architecture secure?',
      {
        plan: () => ({ intent: 'review_design', steps: [{ tool: 'reviewDesign', topics }] }),
        answer: (data) => ({ notes: [note(data)] }),
      },
      options,
    );
  const extras = (reply: unknown) =>
    reply as { suggestedActions?: string[]; suggestedQuestions?: string[] } | undefined;

  it('says what is in place, what to check and what no diagram shows, and never "secure"', async () => {
    const { outcome, reply, requests } = await reviewIt(['security']);
    expect(outcome.status).toBe('succeeded');
    expect(tasks(requests)).toEqual(['advisor_plan', 'advisor_answer']);
    const text = plain(reply?.answer);
    expect(text).toMatch(/^Not confirmed: there are \d points to check about security\./);
    expect(text).toContain('Public traffic passes API Gateway before it reaches a service.');
    expect(text).toContain('No client connects to a database directly.');
    expect(text).toContain('There is no web application firewall (WAF)');
    expect(text).toContain('does not record how callers sign in');
    expect(text).toContain('Not shown in the design: encryption in transit and at rest');
    expect(text).not.toMatch(/\bis secure\b/);
    expect(extras(reply)?.suggestedActions).toEqual(['run_review']);
    // Only facts about the topic can be cited, and the model knows each part's technology.
    const data = dataOf(requests[1]!);
    const cited = new Map(knowledge.cards.flatMap((c) => c.facts.map((f) => [f.factId, f])));
    for (const f of data['facts'])
      expect(['security', 'wafAuth', 'authThrottling']).toContain(cited.get(f.id)?.dimension);
    expect(data['components']).toContainEqual({
      id: 'db',
      label: 'PostgreSQL',
      technology: 'RDS (PostgreSQL)',
    });
  });

  it('an entry without any guard is reported once, as the broken rule', async () => {
    const doc = seed('i1');
    doc.nodes = doc.nodes.filter((n) => n.id !== 'gw');
    doc.edges = doc.edges.filter((e) => e.source !== 'gw' && e.target !== 'gw');
    doc.edges.push({
      id: 'client__lb',
      source: 'client',
      target: 'lb',
      mode: 'sync',
      carries: 'both',
    });
    const text = plain((await reviewIt(['security'], { doc })).reply?.answer);
    expect(text).toContain('Public entry without WAF or rate limiting: ');
    expect(text).not.toContain('There is no web application firewall');
    expect(text).not.toContain('Public traffic passes');
  });

  it('a single-zone database is a reliability point, and the failure tests are offered', async () => {
    const { reply } = await reviewIt(['reliability']);
    expect(plain(reply?.answer)).toMatch(/single availability zone: PostgreSQL/);
    expect(extras(reply)?.suggestedActions).toContain('failure_tests');
  });

  it('a topic the design says nothing about is not called free of problems', async () => {
    const text = plain((await reviewIt(['operations'])).reply?.answer);
    expect(text).toMatch(/^The design does not show enough to judge operations\./);
    expect(text).toContain('Not shown in the design: metrics, logs, traces');
  });

  it('a database in one zone is a data point too, and says who waits for it', async () => {
    const text = plain((await reviewIt(['data_safety'])).reply?.answer);
    expect(text).toMatch(/^Not confirmed: there is one point to check about data safety\./);
    expect(text).toContain(
      'While PostgreSQL is down, calls to it from Redis cache and App service fail.',
    );
    // Under two topics it is still one point.
    const both = plain((await reviewIt(['reliability', 'data_safety'])).reply?.answer);
    expect(both).toMatch(/^Not confirmed: there is one point to check/);
  });

  it('tenant isolation is not a point to check when nothing says that customers share it', async () => {
    const text = plain((await reviewIt(['tenant_isolation'])).reply?.answer);
    expect(text).toMatch(/^This design does not say that several customers share it/);
    expect(text).not.toMatch(/Not confirmed|To check/);
  });

  it.each(['monthlyCost', 'budget'])(
    'a question about the %s names the largest cost, with facts about it to cite',
    async (metric) => {
      const { reply, requests } = await advise('Why is it over budget?', {
        plan: (data) => ({
          intent: 'explain_metric',
          steps: [
            {
              tool: 'explainMetric',
              claimId: data['claims'].find(
                (c: Data) => c['subject'] === 'design' && c['metric'] === metric,
              ).claimId,
            },
          ],
        }),
        answer: (data) => ({ notes: [note(data)] }),
      });
      expect(flowing(reply?.answer)).toMatch(
        /^Monthly cost is \$3,341\.34(, which violates the target of \$1,500\.00)?\. The largest cost is API Gateway\. API Gateway: monthly cost is \$2,395\.20\./,
      );
      expect(dataOf(requests[1]!)['facts'].map((f: Data) => f['id'])).toContain(
        'apigw-request-pricing',
      );
    },
  );

  it('open findings of the last AI review are shown under their topic', async () => {
    const { reply } = await reviewIt(['security'], {
      deps: (deps) =>
        void (deps.store.reviewOf = async () => [
          {
            source: 'reviewer',
            item: 'J6',
            severity: 'warn',
            nodeIds: ['gw'],
            message: 'Nothing checks who is calling.',
          },
          {
            source: 'reviewer',
            item: 'J8',
            severity: 'info',
            nodeIds: ['app'],
            message: 'No traces.',
          },
        ]),
    });
    const text = plain(reply?.answer);
    expect(text).toContain('Found by the AI review:\n• Nothing checks who is calling.');
    expect(text).not.toContain('No traces.');
    expect(extras(reply)?.suggestedActions).toEqual([]);
  });

  it('the checks still answer when the explanation fails', async () => {
    const { outcome, reply } = await advise('Is this secure?', {
      plan: () => ({
        intent: 'review_design',
        steps: [{ tool: 'reviewDesign', topics: ['security'] }],
      }),
      answer: () => ({ notes: [{ kind: 'explain', text: 'It costs 5.', factIds: ['made-up'] }] }),
    });
    expect(outcome.status).toBe('degraded');
    expect(plain(reply?.answer)).toContain('To check:');
  });

  it('"what is wrong with this design?" also reports the targets, for every sample', async () => {
    const all: Topic[] = [
      'security',
      'reliability',
      'data_safety',
      'tenant_isolation',
      'operations',
    ];
    for (const id of ['i1', 'b3', 'b4', 'b5', 'b6'] as const) {
      const { reply } = await reviewIt(all, { doc: seed(id) });
      const text = plain(reply?.answer);
      // The direct answer first, then the targets.
      expect(text, id).toMatch(
        /^The database keeps the order data\.\n\nThis design does not meet every target\./,
      );
      expect(text, id).not.toMatch(/undefined|NaN|\[object/);
      expect(text.includes('Tenant isolation'), id).toBe(id === 'b6');
    }
  });
});

describe('AIA-12 a named replacement', () => {
  const question = 'Should we move the database to NoSQL?';
  const advice: AdvisorPlan = { intent: 'recommend_fix', steps: [{ tool: 'getArchitecture' }] };
  const swap = { tool: 'swapComponent', nodeId: 'db', target: 'nosql.dynamodb' } as const;

  it('is always tried, whatever the plan says', () => {
    expect(codes(advice, known(question))).toEqual(['replacement_not_compared']);
    expect(codes({ intent: 'compare_options', steps: [swap] }, known(question))).toEqual([]);
    expect(codes({ intent: 'recommend_fix', steps: [swap] }, known(question))).toEqual([]);
    // Nothing is named, the design cannot make the change, or the question is about the word.
    expect(codes(advice, known('Should we add a cache?'))).toEqual([]);
    expect(codes(advice, { ...known(question), named: [] })).toEqual([]);
    const cards = { tool: 'getCards', cardIds: [concepts[0]!.cardId] } satisfies AdvisorStep;
    expect(codes({ intent: 'concept', steps: [cards] }, known('What is NoSQL?'))).toEqual([]);
  });

  it('a plan without it is repaired, and the answer has the difference', async () => {
    const { scenarios, requests } = await advise(question, {
      plan: (_data, round) => (round === 1 ? advice : { intent: 'recommend_fix', steps: [swap] }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    expect(tasks(requests).slice(0, 2)).toEqual(['advisor_plan', 'advisor_plan']);
    expect(dataOf(requests[1]!)['repair'][0].allowed).toContain('db to nosql.dynamodb');
    expect(scenarios.requests).toMatchObject([
      { kind: 'swap', target: { nodeId: 'db', target: 'nosql.dynamodb' } },
    ]);
  });
});

describe('AIA-12 layout', () => {
  it('a general question starts with the answer, then the engine’s points, then advice', async () => {
    const { reply } = await advise('Do you think we should add any more cache?', {
      plan: () => ({ intent: 'recommend_fix', steps: [{ tool: 'getArchitecture' }] }),
      answer: (data) => {
        const cite = [data['facts'][0].id] as [string];
        return {
          notes: [
            { kind: 'explain', text: 'Check first which reads repeat.', factIds: cite },
            { kind: 'explain', text: 'A cache helps when they do.', factIds: cite },
            { kind: 'consider', text: 'Cached data can be stale.', factIds: cite },
          ],
        };
      },
    });
    expect(plain(reply?.answer).split('\n')).toEqual([
      'Check first which reads repeat.',
      '',
      'What the numbers show:',
      '• This design does not meet every target.',
      '• Monthly cost is $3,341.34, which violates the target of $1,500.00.',
      '• The largest cost is API Gateway. API Gateway: monthly cost is $2,395.20.',
      '• As traffic grows, PostgreSQL is the first part to reach its limit.',
      '',
      'More detail:',
      '• A cache helps when they do.',
      '',
      'Worth considering:',
      '• Cached data can be stale.',
    ]);
  });

  it('what the engine decided comes before anything the model wrote', async () => {
    const { reply } = await advise('What if traffic grows 3×?', {
      plan: () => ({ intent: 'what_if', steps: [surge] }),
      answer: (data) => ({ notes: [note(data)] }),
    });
    const [lead, , heading] = plain(reply?.answer).split('\n');
    expect(lead).toBe(
      'As traffic grows, PostgreSQL is the first part to reach its limit. No option meets every target.',
    );
    expect(heading).toBe('What the numbers show:');
    // The option's label, not the ID of its change.
    expect(plain(reply?.answer)).not.toMatch(/apigw_to_alb/);
  });

  it('sentences keep their figures, and names with dots are not split', () => {
    const metric = {
      kind: 'metric',
      claimId: 'c1',
      display: '3.5%',
      links: [],
    } satisfies RenderedSegment;
    const text = (value: string) => ({ kind: 'text', text: value }) satisfies RenderedSegment;
    expect(
      sentencesOf([
        text('PostgreSQL on sql.small is at '),
        metric,
        text('. It copes.'),
        text(' Next.'),
      ]).map((s) => s.map((x) => (x.kind === 'text' ? x.text : metric.display)).join('')),
    ).toEqual(['PostgreSQL on sql.small is at 3.5%.', 'It copes.', 'Next.']);
  });
});

describe('AIA-12 refusals', () => {
  const refuse = { intent: 'out_of_scope', steps: [] };

  it('a question about the design is looked at twice, and the second plan runs', async () => {
    const { reply, requests } = await advise('what db is used in this?', {
      plan: (_data, round) =>
        round === 1
          ? refuse
          : {
              intent: 'describe_design',
              steps: [{ tool: 'describeComponents', nodeIds: ['db'] }],
            },
    });
    expect(tasks(requests)).toEqual(['advisor_plan', 'advisor_plan']);
    expect(dataOf(requests[1]!)['repair'][0].code).toBe('maybe_in_scope');
    expect(plain(reply?.answer)).toMatch(/^PostgreSQL: RDS/);
  });

  it('a second refusal stands, and offers questions this design can answer', async () => {
    const { outcome, reply, requests } = await advise('Is this system legal in France?', {
      plan: () => refuse,
    });
    expect(outcome.status).toBe('succeeded');
    expect(tasks(requests)).toEqual(['advisor_plan', 'advisor_plan']);
    expect(plain(reply?.answer)).toMatch(/^I have no checked information/);
    expect((reply as unknown as { suggestedQuestions: string[] }).suggestedQuestions).toContain(
      'Is this design secure?',
    );
  });

  it('a second look that fails keeps the first answer instead of failing the question', async () => {
    const { outcome, reply } = await advise('Is this system legal?', {
      plan: (_data, round) => (round === 1 ? refuse : { intent: 'nonsense' }),
    });
    expect(outcome.status).toBe('succeeded');
    expect(plain(reply?.answer)).toMatch(/^I have no checked information/);
  });

  it('a refusal is not shown to the planner of the next question', () => {
    const at = { threadId: THREAD, versionId: VERSION, createdAt: '2026-12-26T00:00:00.000Z' };
    const history = historyData([
      { ...at, messageId: 'msg_aaaaaaaaaaaaaaaa', role: 'user', question: 'Is it secure?' },
      {
        ...at,
        messageId: 'msg_bbbbbbbbbbbbbbbb',
        role: 'assistant',
        plan: refuse,
        answer: { segments: [{ kind: 'text', text: 'No.' }], withheldClaims: 0, origin: 'live' },
      },
    ]);
    expect(history).toEqual([{ role: 'user', text: 'Is it secure?' }]);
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
