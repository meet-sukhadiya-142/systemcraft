import {
  type ArchitectureDoc,
  type ComputedFinding,
  type JobContext,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
  type PipelineEvent,
  type RenderedAnswer,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { describe, expect, it, vi } from 'vitest';
import { createReviewPipeline } from '../src/index.js';
import { reviewFacts } from '../src/context/review.js';
import { drafted, type Scenario, TEXT } from './drafts.js';
import {
  bundles,
  draftHarness,
  draftJob,
  drive,
  fixtureLlm,
  knowledge,
  prompts,
  seed,
} from './helpers.js';

// Whole designs are sized here, several a test: about a second each, and several times that on a busy CI machine.
vi.setConfig({ testTimeout: 60_000 });

// AID-03 · R1 gives an advisory second opinion: blind to how a design was made, checked by G1, G6 and G7, and never a
// change to anything.

const pipeline = createReviewPipeline(prompts);
const i1 = seed('i1');
type Data = Record<string, any>;
const dataOf = (request: LlmCallRequest<unknown>): Data =>
  JSON.parse(request.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length)) as Data;

const good = {
  item: 'J6',
  severity: 'warn',
  nodeIds: ['gw'],
  rationale: 'API Gateway does not check who calls it.',
  factIds: ['apigw-authorizer-options'],
  claimIds: [],
  confidence: 'high',
};

/** Answers each call with the next list of findings; the last one repeats. */
function answering(...answers: Data[][]) {
  const requests: LlmCallRequest<unknown>[] = [];
  const llm: LlmPort = {
    async call(request) {
      const findings = answers[Math.min(requests.length, answers.length - 1)];
      requests.push(request);
      const meta = { origin: 'fixture', cached: false, attempt: 1, usage: null } as const;
      const parsed = request.schema.safeParse({ findings });
      return parsed.success
        ? { ...meta, costMicroUsd: 0, status: 'ok', value: parsed.data }
        : { ...meta, costMicroUsd: 0, status: 'invalid', code: 'E_SCHEMA_INVALID' };
    },
  };
  return { llm, requests };
}
const stopping = (status: 'refused' | 'blocked', code: string): LlmPort => ({
  call: async () =>
    ({
      origin: 'fixture',
      cached: false,
      attempt: 1,
      usage: null,
      costMicroUsd: 0,
      status,
      code,
    }) satisfies LlmCallResult<never>,
});

async function review(
  llm: LlmPort,
  change: Partial<JobContext> & { doc?: ArchitectureDoc; k?: Data } = {},
) {
  const { doc = i1, k, ...job } = change;
  const result = evaluate({ doc }, bundles);
  if (!result.valid) throw new Error('invalid');
  const { deps } = draftHarness(llm);
  const saved: ComputedFinding[][] = [];
  const checkpoints: string[] = [];
  const runId = 'run_aaaaaaaaaaaaaaaa';
  const { outcome, events } = await drive(
    pipeline,
    draftJob('', {
      kind: 'review',
      input: { kind: 'review' },
      remaining: { llmCalls: 1, repairs: 2, searchEvaluations: 0 },
      baseline: {
        input: { doc },
        inputHash: result.inputHash,
        runId,
        inputOrigins: {},
        source: 'basis',
      },
      ...job,
    }),
    {
      ...deps,
      knowledge: { ...deps.knowledge, k: { ...deps.knowledge.k, ...k } },
      engine: {
        ...deps.engine,
        getRun: async () => ({ runId, input: { doc }, result, durationMs: 1 }),
      },
      store: {
        ...deps.store,
        saveFindings: async (findings) => {
          saved.push(findings);
          return [];
        },
      },
      checkpoint: { load: async () => ({}), save: async (step) => void checkpoints.push(step) },
    },
  );
  return { outcome, events, saved, checkpoints, findings: saved[0] ?? [] };
}
const gateOf = (events: PipelineEvent[], name: string) =>
  events.flatMap((e) => (e.type === 'gate' && e.data.gate === name ? [e.data] : []))[0];
const messageOf = (finding: ComputedFinding): RenderedAnswer => {
  if (typeof finding.message === 'string') throw new Error('not rendered');
  return finding.message;
};
const textOf = (finding: ComputedFinding) =>
  messageOf(finding)
    .segments.map((s) => (s.kind === 'text' ? s.text : s.kind === 'metric' ? s.display : ''))
    .join('');

describe('AID-03 reviewer', () => {
  it('stores a cited finding of the rubric, most serious first, and says nothing about its confidence', async () => {
    const { llm } = answering([
      { ...good, severity: 'info', item: 'J7' },
      good,
      { ...good, severity: 'error', item: 'J1', nodeIds: ['db'] },
    ]);
    const { outcome, findings, events, checkpoints } = await review(llm);
    expect(outcome).toEqual({
      status: 'succeeded',
      result: { type: 'findings', id: 'job_aaaaaaaaaaaaaaaa' },
    });
    expect(findings.map((f) => [f.source, f.severity, f.item])).toEqual([
      ['reviewer', 'error', 'J1'],
      ['reviewer', 'warn', 'J6'],
      ['reviewer', 'info', 'J7'],
    ]);
    expect(messageOf(findings[1]!)).toMatchObject({
      segments: [
        { kind: 'text', text: good.rationale },
        { kind: 'citation', factId: 'apigw-authorizer-options' },
      ],
      withheldClaims: 0,
      origin: 'fixture',
    });
    expect(JSON.stringify(findings)).not.toContain('confidence');
    expect(gateOf(events, 'G1')).toMatchObject({ status: 'pass' });
    expect(gateOf(events, 'G7')).toMatchObject({ status: 'pass' });
    expect(checkpoints).toEqual(['review']);
  });

  it('G1 · an unknown component goes back once, and never takes a sound finding with it', async () => {
    const { llm, requests } = fixtureLlm('edge-unknown-node');
    const { outcome, findings, events } = await review(llm);
    expect(outcome.status).toBe('succeeded');
    expect(findings.map((f) => f.nodeIds)).toEqual([['gw']]);
    expect(gateOf(events, 'G1')).toMatchObject({ status: 'repaired' });
    expect(requests.map((r) => r.repair ?? false)).toEqual([false, true]);
    expect(dataOf(requests[1]!)['repair']).toEqual([
      expect.objectContaining({
        code: 'unknown_component',
        field: '/findings/1/nodeIds',
        allowed: expect.stringContaining('gw'),
      }),
    ]);
  });

  it('when the repairs run out, the wrong findings are left out and the gate says so', async () => {
    const { llm, requests } = answering([good, { ...good, item: 'J3', nodeIds: ['stripe'] }]);
    const { outcome, findings, events } = await review(llm);
    expect(requests).toHaveLength(3);
    expect(outcome.status).toBe('succeeded');
    expect(findings).toHaveLength(1);
    expect(gateOf(events, 'G1')).toMatchObject({
      status: 'warn',
      details: [{ code: 'unknown_component' }],
    });
  });

  it.each([
    ['a figure', { rationale: 'The gateway handles 1,000 calls.' }, 'raw_number', 'rationale'],
    ['a verdict', { rationale: 'This misses the budget.' }, 'verdict', 'rationale'],
    ['an unknown fact', { factIds: ['made-up'] }, 'unbound_fact', 'factIds'],
    [
      'a fact about a component the design does not have',
      { factIds: ['ddb-eventual-default'] },
      'unbound_fact',
      'factIds',
    ],
    ['an unissued figure', { claimIds: ['c999'] }, 'unissued_claim', 'claimIds'],
    ['a question that is not in the rubric', { item: 'REL-01' }, 'unknown_item', 'item'],
    ['no component', { nodeIds: [] }, 'unknown_component', 'nodeIds'],
  ])('G1, G6, G7 · %s withholds the finding', async (_, change, code, field) => {
    const { llm, requests } = answering([{ ...good, ...change }]);
    const { outcome, saved } = await review(llm);
    expect(dataOf(requests[1]!)['repair'][0]).toMatchObject({
      code,
      field: `/findings/0/${field}`,
    });
    // Nothing that may be shown is not the same as a review without findings.
    expect(outcome).toMatchObject({ status: 'failed', error: { code: 'E_CLAIMS_WITHHELD' } });
    expect(saved).toEqual([]);
  });

  it('no findings is a valid review', async () => {
    const { outcome, saved } = await review(answering([]).llm);
    expect(outcome.status).toBe('succeeded');
    expect(saved).toEqual([[]]);
  });

  it('a figure is read by code from the stored run', async () => {
    let claimId = '';
    const { llm } = answering([good]);
    const picking: LlmPort = {
      call: (request) => {
        claimId = dataOf(request)['claims'].find(
          (c: Data) => c['subject'] === 'gw' && c['metric'] === 'monthlyCost',
        ).claimId;
        return answering([{ ...good, claimIds: [claimId] }]).llm.call(request);
      },
    };
    expect(textOf((await review(llm)).findings[0]!)).not.toMatch(/\d/);
    const { findings } = await review(picking);
    expect(textOf(findings[0]!)).toBe(`${good.rationale} API Gateway: monthly cost is $2,395.20.`);
  });

  it('a suggested change must apply; its component then comes first', async () => {
    const fixable = { ...good, nodeIds: ['lb', 'gw'], suggestedMoveId: 'apigw_to_alb' };
    const { findings } = await review(answering([fixable]).llm);
    expect(findings).toMatchObject([{ nodeIds: ['gw', 'lb'], fixMoveId: 'apigw_to_alb' }]);

    // The database cannot take that change: the finding stands without it.
    const { llm, requests } = answering([{ ...fixable, nodeIds: ['db'] }]);
    const other = await review(llm);
    expect(dataOf(requests[1]!)['repair'][0]).toMatchObject({ code: 'move_not_allowed' });
    expect(other.outcome.status).toBe('succeeded');
    expect(other.findings).toMatchObject([{ nodeIds: ['db'] }]);
    expect(other.findings[0]).not.toHaveProperty('fixMoveId');
  });

  it('a change of a connection names both of its ends, the caller first', async () => {
    const finding = { ...good, nodeIds: ['db', 'app'], suggestedMoveId: 'make_async_via_queue' };
    const { findings } = await review(answering([finding]).llm);
    expect(findings).toMatchObject([{ nodeIds: ['app', 'db'], fixMoveId: 'make_async_via_queue' }]);
  });

  it('A§10.9 · the context is blind and carries no stored value of a figure', async () => {
    const { proposals } = await drafted('flash-sale');
    const p = proposals[0]!;
    const { llm, requests } = answering([]);
    await review(llm, {
      doc: p.proposedVersionDoc,
      policy: p.policy,
      proposal: {
        proposalId: 'prp_aaaaaaaaaaaaaaaa',
        doc: p.proposedVersionDoc,
        inputHash: 'h',
        runId: 'run_aaaaaaaaaaaaaaaa',
        policyDigest: 'd',
        ...(p.proposedRequirement ? { proposedRequirement: p.proposedRequirement } : {}),
      },
    });
    const data = dataOf(requests[0]!);
    expect(Object.keys(data).sort()).toEqual([
      'alreadyFound',
      'capabilities',
      'changes',
      'claims',
      'components',
      'design',
      'facts',
      'requirement',
      'rubric',
    ]);
    expect(data['requirement'].summary).toContain('Flash-sale checkout');
    expect(data['rubric'].map((r: Data) => r['id'])).toEqual([
      'J1',
      'J2',
      'J3',
      'J4',
      'J5',
      'J6',
      'J7',
      'J8',
    ]);
    expect(data['alreadyFound'].misses).toEqual(['budget']);
    for (const claim of data['claims']) {
      expect(Object.keys(claim)).not.toContain('value');
      expect(Object.keys(claim)).not.toContain('operand');
    }
    const sent = JSON.stringify(data);
    for (const hint of ['AI draft', 'ai_draft', 'gpt', 'prp_', 'diffSummary'])
      expect(sent).not.toContain(hint);
  });

  it('every kind of evidence reaches the prompt of a large design, whatever its name starts with', async () => {
    const { proposals } = await drafted('b6-saas');
    const { llm, requests } = answering([]);
    await review(llm, { doc: proposals[0]!.proposedVersionDoc, policy: proposals[0]!.policy });
    const facts: Data[] = dataOf(requests[0]!)['facts'];
    expect(facts.length).toBeLessThanOrEqual(160);
    const ids = facts.map((f) => f['id']);
    for (const id of [
      'apigw-authorizer-options',
      'tenant-context-every-query',
      'sched-worker-idempotent',
      'cb-retry-idempotent',
    ])
      expect(ids).toContain(id);
  });

  it('past the limit every card still gives some of its facts', () => {
    const facts = knowledge.cards.flatMap((c) => c.facts);
    const kept = reviewFacts(facts);
    expect(kept).toHaveLength(160);
    const judged = new Set(facts.filter((f) => f.dimension === 'reliability').map((f) => f.cardId));
    const given = new Set(kept.map((f) => f.cardId));
    for (const cardId of judged) expect(given).toContain(cardId);
  });

  it('AID-FR-23 · another rubric or requirement asks again for the same graph', async () => {
    const hashOf = async (change: Parameters<typeof review>[1]) => {
      const { llm, requests } = answering([]);
      await review(llm, change);
      return requests[0]!.contextHash;
    };
    const { proposals } = await drafted('i1');
    const { policy, proposedRequirement } = proposals[0]!;
    const base = await hashOf({});
    expect(await hashOf({})).toBe(base);
    expect(await hashOf({ k: { judgement: [{ id: 'J1', question: 'Another?' }] } })).not.toBe(base);
    expect(
      await hashOf({
        policy,
        requirement: { rev: 1, spec: proposedRequirement!.spec } as JobContext['requirement'],
      }),
    ).not.toBe(base);
  });

  it('says why a review did not happen, and never calls that "no findings"', async () => {
    const none = await review(answering([good]).llm, { baseline: null });
    expect(none.outcome).toMatchObject({ status: 'failed', error: { code: 'E_VALIDATION' } });
    const refused = await review(stopping('refused', 'E_REFUSED'));
    expect(refused.outcome).toMatchObject({ status: 'failed', error: { code: 'E_REFUSED' } });
    const blocked = await review(stopping('blocked', 'E_BUDGET_BLOCKED'));
    expect(blocked.outcome).toMatchObject({ status: 'blocked' });
    const unreadable = await review(answering([{ item: 'J1' }]).llm);
    expect(unreadable.outcome).toMatchObject({
      status: 'failed',
      error: { code: 'E_SCHEMA_INVALID' },
    });
    for (const r of [none, refused, blocked, unreadable]) expect(r.saved).toEqual([]);
  });

  it('a retry finds the saved review and asks nothing', async () => {
    const { llm, requests } = answering([good]);
    const { outcome, saved } = await review(llm, { checkpoint: { review: { findings: 1 } } });
    expect(outcome.status).toBe('succeeded');
    expect([requests, saved]).toEqual([[], []]);
  });

  // I1's saved review is about its gateway, which a draft no longer has (AIA-11), so that one needs its repair.
  it.each((Object.keys(TEXT) as Scenario[]).filter((s) => s !== 'i1'))(
    'the %s draft has a simulated review that passes every check at once',
    async (scenario) => {
      const { proposals } = await drafted(scenario);
      const { llm, requests } = fixtureLlm(scenario);
      const { outcome, findings } = await review(llm, {
        doc: proposals[0]!.proposedVersionDoc,
        policy: proposals[0]!.policy,
      });
      expect(outcome.status).toBe('succeeded');
      expect(requests).toHaveLength(1);
      expect(findings.length).toBeGreaterThan(0);
    },
  );
});
