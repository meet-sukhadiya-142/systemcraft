import {
  type ArchitectureDoc,
  type CandidateEvent,
  type ClaimSet,
  type EnumerateControl,
  type JobContext,
  type LlmCallRequest,
  type LlmPort,
  type PolicyContext,
  type RenderedSegment,
  type SearchResult,
  type SearchScope,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import {
  applyMove,
  cheapestWithoutBudget,
  declareSpace,
  enumerate,
  inputAt,
  legalMoves,
} from '@systemcraft/optimizer';
import { describe, expect, it, vi } from 'vitest';
import { createArchitectPipeline } from '../src/index.js';
import {
  bundles,
  draftHarness,
  draftJob,
  drive,
  noPolicy,
  prompts,
  scenarioHarness,
  seed,
} from './helpers.js';

// Whole designs are sized here, several a test: about a second each, and several times that on a busy CI machine.
vi.setConfig({ testTimeout: 60_000 });

// AID-02 · the model proposes, the engine checks, and only the finished search proves. The search here is the real
// enumerator behind the port; the stored search, its certificate and Apply run in the server's own tests.

const pipeline = createArchitectPipeline(prompts);
const i1 = seed('i1');
const VERSION = 'ver_aaaaaaaaaaaaaaaa';
type Data = Record<string, any>;
const dataOf = (request: LlmCallRequest<unknown>): Data =>
  JSON.parse(request.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length)) as Data;

const change = (moveId: string, target: string, to?: string): Data => ({
  moveId,
  targetIds: [target],
  params: to ? { target: { kind: 'entity', id: to } } : {},
  addresses: 'cost',
  rationale: 'It helps.',
  factIds: ['apigw-request-pricing'],
});

async function architect(
  options: {
    doc?: ArchitectureDoc;
    /** What the model answers per round; the last one repeats. */
    moves?: Data[][];
    explain?: (data: Data) => Partial<ClaimSet>;
    policy?: PolicyContext;
    /** Stops the search after this many stored steps. */
    stopAfter?: number;
    /** The search finishes only after the model's rounds. */
    slow?: boolean;
    job?: Partial<JobContext>;
    input?: Data;
    down?: string[];
  } = {},
) {
  const doc = options.doc ?? i1;
  const policy = options.policy ?? noPolicy;
  const requests: LlmCallRequest<unknown>[] = [];
  let round = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const llm: LlmPort = {
    async call(request) {
      requests.push(request);
      const meta = {
        origin: 'fixture',
        cached: false,
        attempt: 1,
        usage: null,
        costMicroUsd: 0,
      } as const;
      if (request.task === 'architect_explain') release();
      if (options.down?.includes(request.task)) {
        return { ...meta, status: 'error', code: 'E_GATEWAY_UNAVAILABLE' };
      }
      const plans = options.moves ?? [[]];
      const value =
        request.task === 'architect_moves'
          ? { moves: plans[Math.min(round++, plans.length - 1)] }
          : {
              claimIds: [],
              prosCons: [],
              notes: [
                {
                  kind: 'explain',
                  text: 'This follows from how the component works.',
                  factIds: [dataOf(request)['facts'][0].id],
                },
              ],
              ...options.explain?.(dataOf(request)),
            };
      const parsed = request.schema.safeParse(value);
      return parsed.success
        ? { ...meta, status: 'ok', value: parsed.data }
        : { ...meta, status: 'invalid', code: 'E_SCHEMA_INVALID' };
    },
  };
  const { deps, proposals, reports } = draftHarness(llm);
  const runs = scenarioHarness(doc);
  const candidates: CandidateEvent[] = [];
  const steps: Record<string, unknown> = {};
  const evaluated = evaluate({ doc }, bundles);
  if (!evaluated.valid) throw new Error('invalid baseline');
  deps.engine.getRun = async (runId) => runs.runs.get(runId)!;
  deps.engine.run = async (input) => {
    const result = evaluate(input, bundles);
    if (!result.valid) return { ok: false, issues: result.issues };
    const runId = runs.store(input, result);
    const { inputHash, resultHash } = result;
    return { ok: true, run: { runId, inputHash, resultHash, result } };
  };
  deps.store.saveCandidate = async (event) => void candidates.push(event);
  deps.checkpoint.save = async (id, value) => void (steps[id] = structuredClone(value));
  deps.optimizer.applyMove = applyMove;
  let scope: SearchScope | undefined;
  deps.optimizer.declareScope = async (baseline, request) =>
    (scope = {
      scopeId: 'scp_aaaaaaaaaaaaaaaa',
      basisId: null,
      baselineRunId: baseline.runId,
      requirementRev: null,
      space: {
        scopeId: 'scp_aaaaaaaaaaaaaaaa',
        ...declareSpace({ doc }, request, bundles, policy),
      },
      spaceDigest: '0'.repeat(64),
      policyDigest: '0'.repeat(64),
      versions: {
        engine: 'e',
        catalog: 'c',
        pricingSnapshot: 'p',
        assumptions: 'a',
        knowledge: 'k',
      },
      createdAt: '2026-12-26T00:00:00.000Z',
      policy,
      proposalId: null,
      buildSha: 'test',
    });
  deps.optimizer.search = (declared) => {
    const finish = async () => {
      if (options.slow) await Promise.race([held, new Promise((r) => setTimeout(r, 400))]);
      const search = enumerate({ doc }, declared.space, bundles, policy);
      let stored = 0;
      let control: EnumerateControl | undefined;
      for (;;) {
        const next = search.next(control);
        if (next.done) {
          const summary = next.value;
          if (summary.status === 'INFEASIBLE') {
            const priced = cheapestWithoutBudget({ doc }, declared.space, bundles, policy);
            if (priced) summary.withoutBudget = priced;
          }
          const position = summary.winner?.position ?? summary.continuation?.incumbent?.position;
          const input = position && inputAt({ doc }, declared.space, position, policy, bundles);
          const best = input && evaluate(input, bundles);
          const runId = input && best?.valid ? runs.store(input, best) : undefined;
          const refs = {
            scopeId: declared.scopeId,
            coverageId: 'cov_aaaaaaaaaaaaaaaa',
            certificateId: 'crt_aaaaaaaaaaaaaaaa',
          };
          const result = (
            summary.status === 'OPTIMAL'
              ? { ...refs, status: 'OPTIMAL', winnerRunId: runId! }
              : summary.status === 'INFEASIBLE'
                ? { ...refs, status: 'INFEASIBLE', limiting: summary.limiting ?? [] }
                : {
                    scopeId: refs.scopeId,
                    coverageId: refs.coverageId,
                    status: 'INCOMPLETE',
                    reason: 'The search was cancelled.',
                    ...(runId ? { bestVerifiedRunId: runId } : {}),
                  }
          ) as SearchResult;
          return { result, summary };
        }
        if (next.value.kind !== 'candidate') stored += 1;
        control = stored === options.stopAfter ? { stop: 'cancelled' } : undefined;
      }
    };
    return { candidates: (async function* () {})(), done: finish() };
  };
  const baselineRunId = runs.store({ doc }, evaluated);
  const job = draftJob('', {
    kind: 'architect',
    input: {
      kind: 'architect',
      mode: 'improve',
      basis: { versionId: VERSION },
      ...options.input,
    } as JobContext['input'],
    policy,
    baseVersionId: VERSION,
    baseline: {
      input: { doc },
      inputHash: evaluated.inputHash,
      runId: baselineRunId,
      inputOrigins: { '/workload/rps': 'user' },
      source: 'basis',
    },
    remaining: { llmCalls: 4, repairs: 2, searchEvaluations: 256 },
    ...options.job,
  });
  const done = await drive(pipeline, job, deps);
  const text = (reports[0]?.narrative.segments ?? [])
    .map((s: RenderedSegment) =>
      s.kind === 'text' ? s.text : s.kind === 'metric' ? s.display : '',
    )
    .join('');
  const rounds = requests.filter((r) => r.task === 'architect_moves');
  return { ...done, requests, rounds, proposals, reports, candidates, steps, text, scope, job };
}

/** I1 with its sizes as they are: the gateway is the only thing to change (A§8.12.1). */
const INGRESS = { space: { preset: 'i1_ingress' } };

describe('AID-02 legal changes', () => {
  it('lists only changes that apply to the design', () => {
    const moves = legalMoves({ doc: i1 }, [], bundles, noPolicy).map(
      (m) => `${m.moveId}:${m.targetIds[0]}`,
    );
    expect(moves).toEqual(
      expect.arrayContaining(['apigw_to_alb:gw', 'swap:db', 'make_async_via_queue:app__db']),
    );
    expect(new Set(moves).size).toBe(moves.length);
    const locked = legalMoves({ doc: i1 }, [{ nodeId: 'gw', what: 'variant' }], bundles, noPolicy);
    expect(locked.some((m) => m.targetIds[0] === 'gw')).toBe(false);
  });
});

describe('AID-02 the proof', () => {
  it('I1 ingress: removes the gateway, saves $2,395.20 and stores one certified proposal', async () => {
    const { outcome, proposals, text, reports } = await architect({ input: INGRESS });
    expect(outcome).toMatchObject({
      status: 'succeeded',
      result: { type: 'report' },
      search: { status: 'OPTIMAL' },
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      versionOrigin: 'ai_architect',
      baseVersionId: VERSION,
      inputOrigins: { '/workload/rps': 'user' },
    });
    expect(proposals[0]!.proposedVersionDoc.nodes.some((n) => n.id === 'gw')).toBe(false);
    expect(proposals[0]!.proposedVersionDoc.nodes.some((n) => n.id === 'lb')).toBe(true);
    expect(text).toMatch(
      /^Proven: the proposed design has the lowest cost of all designs in the searched space\. It would replace API Gateway with an Application Load Balancer\..*saves \$2,395\.20 a month/,
    );
    // Every figure is a link, never part of a sentence.
    const words = reports[0]!.narrative.segments.flatMap((s) =>
      s.kind === 'text' ? [s.text] : [],
    );
    expect(words.join('')).not.toMatch(/\d/);
  });

  it('an unfinished search proposes nothing and proves nothing', async () => {
    const { outcome, proposals, text } = await architect({ stopAfter: 1 });
    expect(outcome).toMatchObject({ status: 'degraded', search: { status: 'INCOMPLETE' } });
    expect(proposals).toEqual([]);
    expect(text).toMatch(/^The search is not finished, so nothing is proven yet\./);
    expect(text).not.toMatch(/Proven|lowest cost/);
  });

  it('names the cost no allowed change is about, and says when it alone breaks the budget', async () => {
    const doc = structuredClone(i1);
    doc.constraints.monthlyBudgetUsd = 100;
    const { text } = await architect({
      doc,
      stopAfter: 1,
      input: { space: { locks: [{ nodeId: 'gw', what: 'variant' }] } },
    });
    expect(text).toContain(
      'The largest cost is API Gateway. This design, API Gateway: monthly cost is $2,395.20.',
    );
    expect(text).toContain('That part alone is over the budget.');
    expect(text).toContain('None of the changes the Architect can make is about that part.');
    // With the gateway free to go, that sentence would be wrong.
    const open = await architect({ doc, stopAfter: 1 });
    expect(open.text).not.toContain('None of the changes');
  });

  it('no design in the space: says so with what stands in the way, and proposes nothing', async () => {
    const doc = structuredClone(i1);
    doc.constraints.monthlyBudgetUsd = 10;
    const { outcome, proposals, text } = await architect({ doc, input: INGRESS });
    expect(outcome).toMatchObject({ status: 'succeeded', search: { status: 'INFEASIBLE' } });
    expect(proposals).toEqual([]);
    expect(text).toMatch(/^Proven: no design in the searched space meets every target\. .*budget/);
  });

  it('over a budget nothing fits, it says the least the budget has to be, and what that design changes', async () => {
    const doc = structuredClone(i1);
    doc.constraints.monthlyBudgetUsd = 300;
    const { text, reports, proposals } = await architect({ doc });
    expect(proposals).toEqual([]);
    expect(text).toMatch(
      /^Proven: no design in the searched space meets every target\. Only the budget stands in the way\. The cheapest design that meets the other targets: monthly cost is \$729\.40, which violates the target of \$300\.00\. Raise the budget to at least that/,
    );
    expect(text).toContain(
      '• The cheapest design would replace API Gateway with an Application Load Balancer; resize App service, Redis cache.',
    );
    // Its figure opens a stored run, like every other one.
    const figure = reports[0]!.narrative.segments.find(
      (s) => s.kind === 'metric' && s.display === '$729.40',
    );
    expect(figure).toMatchObject({ links: [{ runId: expect.stringMatching(/^run_/) }] });
  });

  it('when more than the budget is missed, it names each miss with its component and promises no budget', async () => {
    const doc = structuredClone(i1);
    doc.constraints.monthlyBudgetUsd = 300;
    doc.constraints.maxLatencyMs = 1;
    const { text } = await architect({ doc });
    expect(text).toMatch(/The closest one still misses: .*latency/);
    expect(text).not.toMatch(/Only the budget|Raise the budget to at least/);
  });

  it('puts the answer first and what the saving costs in speed beside it', async () => {
    const { text } = await architect({});
    const [lead, figures] = text.split('\n\n');
    expect(lead).toMatch(/^Proven: .*saves \$[\d,.]+ a month/);
    expect(figures).toMatch(/^What the numbers show:\n• /);
    expect(figures).toMatch(/• Proposed design has a slowest-path latency .* ms higher/);
  });

  it('a design that is already the cheapest stays as it is', async () => {
    const first = await architect({ input: INGRESS });
    const { outcome, proposals, text } = await architect({
      doc: first.proposals[0]!.proposedVersionDoc,
      input: INGRESS,
    });
    expect(outcome.search?.status).toBe('OPTIMAL');
    expect(proposals).toEqual([]);
    expect(text).toMatch(/^No change in the searched space gives a cheaper design/);
  });
});

describe('AID-02 model rounds', () => {
  it('sees the problem by ID and the legal list, and no stored figure', async () => {
    const { rounds } = await architect({ slow: true });
    const data = dataOf(rounds[0]!);
    expect(data['diagnosis']).toMatchObject({ misses: ['budget'], firstLimit: 'db' });
    expect(data['diagnosis'].costDrivers[0]).toBe('gw');
    expect(data['allowed']).toContainEqual(
      expect.objectContaining({ moveId: 'apigw_to_alb', target: 'gw' }),
    );
    expect(JSON.stringify(rounds[0]!.messages)).not.toMatch(/3,?341|2,?395/);
  });

  it('an idea is sized, run and stored with its place in the space; a combination is one more idea', async () => {
    const { candidates, rounds, steps } = await architect({
      slow: true,
      moves: [[change('apigw_to_alb', 'gw'), change('swap', 'app', 'serverless.lambda')], []],
    });
    expect(rounds).toHaveLength(2);
    const changes = candidates.map((c) => c.switchesOn.join('+'));
    expect(changes).toEqual([
      'apigw_to_alb:gw',
      'swap:app:serverless.lambda',
      'apigw_to_alb:gw+swap:app:serverless.lambda',
    ]);
    expect(candidates.every((c) => c.source === 'agent' && c.resultHash)).toBe(true);
    expect(candidates[0]).toMatchObject({ decision: 'kept', verdict: 'FEASIBLE' });
    for (const c of candidates)
      expect(c.position === undefined).toBe(c.reasonCode === 'OUTSIDE_SCOPE');
    expect(dataOf(rounds[1]!)['tried'][0]).toMatchObject({
      changes: ['apigw_to_alb:gw'],
      outcome: 'better',
    });
    expect(steps['architect.rounds']).toMatchObject({ rounds: 2, finished: true });
  });

  it('an unknown change runs nothing; the repair names what is allowed', async () => {
    const { rounds, candidates, outcome } = await architect({
      slow: true,
      moves: [[change('shard_db', 'db')]],
    });
    // One answer and the job's two repairs, then the rounds end and the search still proves its result.
    expect(rounds).toHaveLength(3);
    expect(dataOf(rounds[1]!)['repair'][0].allowed).toContain('apigw_to_alb:gw');
    expect(candidates).toEqual([]);
    expect(outcome.search?.status).toBe('OPTIMAL');
  });

  it('stops after a round that does not improve, and never makes a fourth', async () => {
    const same = await architect({
      slow: true,
      moves: [[change('apigw_to_alb', 'gw')], [change('swap', 'db', 'nosql.dynamodb')]],
    });
    expect(same.rounds).toHaveLength(2);
    const calls = await architect({
      slow: true,
      job: { remaining: { llmCalls: 2, repairs: 0, searchEvaluations: 256 } },
    });
    // One call is kept for the explanation.
    expect(calls.rounds).toHaveLength(1);
    expect(calls.requests.at(-1)?.task).toBe('architect_explain');
  });

  it('a model that is down never stops the search; the result is stated without an explanation', async () => {
    const { outcome, proposals, text } = await architect({
      slow: true,
      input: INGRESS,
      down: ['architect_moves', 'architect_explain'],
    });
    expect(outcome).toMatchObject({ status: 'degraded', search: { status: 'OPTIMAL' } });
    expect(proposals).toHaveLength(1);
    expect(text).toMatch(/^Proven: .*AI explanation unavailable/s);
  });

  it('a second attempt repeats no completed round and writes no second report', async () => {
    const moves = [[change('apigw_to_alb', 'gw')], []];
    const first = await architect({ slow: true, moves });
    expect(first.rounds).toHaveLength(2);
    const again = await architect({
      slow: true,
      moves,
      job: { attempt: 2, checkpoint: first.steps },
    });
    expect(again.requests).toEqual([]);
    expect(again.reports).toEqual([]);
    expect(again.outcome).toEqual(first.outcome);
  });

  it('an idea outside a narrow space is mentioned apart from the proof, and never proposed', async () => {
    const { text, proposals, candidates } = await architect({
      slow: true,
      input: { space: { preset: 'i1_ingress' } },
      moves: [[change('apigw_to_alb', 'gw')], []],
    });
    // The preset keeps every size, so the resized idea is not a design of its space.
    expect(candidates[0]).toMatchObject({ reasonCode: 'OUTSIDE_SCOPE', verdict: 'FEASIBLE' });
    expect(text).toMatch(
      /Outside the searched space, the AI also suggested to replace API Gateway/,
    );
    expect(text).toContain('no proof covers it');
    expect(proposals).toHaveLength(1);
    expect(
      proposals[0]!.proposedVersionDoc.nodes.find((n) => n.id === 'app')?.config['replicas'],
    ).toBe(4);
  });

  it('a pinned change is checked first, and one that does not apply is reported', async () => {
    const pinned = await architect({
      input: { pinnedMove: { moveId: 'apigw_to_alb', targetIds: ['gw'] } },
    });
    expect(pinned.candidates[0]).toMatchObject({
      source: 'pinned',
      switchesOn: ['apigw_to_alb:gw'],
    });
    const wrong = await architect({
      input: { pinnedMove: { moveId: 'add_cache', targetIds: ['db'] } },
    });
    expect(wrong.events).toContainEqual(
      expect.objectContaining({
        type: 'gate',
        data: expect.objectContaining({ gate: 'G4', status: 'warn' }),
      }),
    );
  });
});
