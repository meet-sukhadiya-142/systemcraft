import { fileURLToPath } from 'node:url';
import {
  type ComputedOption,
  type DecisionReportDetail,
  decisionReportDetailSchema,
  hashCanonical,
  type JobContext,
  type JobOutcome,
  type Knowledge,
  type PipelineDeps,
  type PipelineEvent,
  type PolicyContext,
  type ScenarioSet,
  scenarioSetSchema,
  type StoredRun,
} from '@systemcraft/domain';
import { loadDefaultKnowledge, retrieve } from '@systemcraft/knowledge';
import { createBasis, surge } from '@systemcraft/scenarios';
import { describe, expect, it } from 'vitest';
import { REASONS } from '../src/claims/reasons.js';
import { renderDecision } from '../src/claims/decision.js';
import { createReportPipeline } from '../src/pipelines/report.js';
import { loadPrompts } from '../src/prompts.js';
import { apiFixture, bundles, fixtureLlm, seed, knowledge } from './helpers.js';

const loaded = loadDefaultKnowledge();
if (!loaded.ok) throw new Error('knowledge failed to load');
const k: Knowledge = loaded.knowledge;
const prompts = loadPrompts(fileURLToPath(new URL('../prompts', import.meta.url)));
const policy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: '0'.repeat(64),
};

const set = scenarioSetSchema.parse(apiFixture('scenario-set.surge-3x.json'));
/** The runs behind the stored set, recomputed from the same basis: the set names them but does not carry them. */
const i1 = seed('i1');
const computed: ComputedOption[] = surge(
  createBasis(
    {
      versionId: set.versionId,
      docHash: hashCanonical(i1),
      requirementRev: null,
      doc: i1,
      surge: { kind: 'surge', multiplier: 1, mode: 'sustained' },
      knowledgeVersion: 'test',
    },
    bundles,
  ),
  { kind: 'surge', multiplier: 3, mode: 'sustained' },
  bundles,
  policy,
).options;
const storedRuns = new Map(
  set.options.map((option): [string, StoredRun] => {
    const from = computed.find((o) => o.optionKey === option.optionId);
    if (!from?.input || !from.result?.valid || option.runId === null) throw new Error(option.label);
    return [
      option.runId,
      { runId: option.runId, input: from.input, result: from.result, durationMs: 1 },
    ];
  }),
);

const unused = () => Promise.reject(new Error('not used'));
async function report(
  scenario: string,
  options: { repairs?: number; stored?: ScenarioSet; checkpoint?: Record<string, unknown> } = {},
) {
  const { llm, requests } = fixtureLlm(scenario);
  const saved: unknown[] = [];
  const steps: Record<string, unknown> = {};
  const deps: PipelineDeps = {
    llm,
    engine: {
      getRun: (runId) => {
        const run = storedRuns.get(runId);
        return run ? Promise.resolve(run) : unused();
      },
      run: unused,
      validate: unused,
      explain: unused,
    },
    // Reaching any of these would be re-planning or recomputing.
    optimizer: {
      sizeAll: unused,
      applyMove: () => {
        throw new Error('not used');
      },
      declareScope: unused,
      search: () => {
        throw new Error('not used');
      },
      resumable: unused,
    },
    scenarios: { run: unused, get: () => Promise.resolve(options.stored ?? set) },
    knowledge: {
      k,
      retrieve: (request) => retrieve(request, k),
      conceptCatalog: () => [],
      evaluatePredicate: () => {
        throw new Error('not used');
      },
    },
    bundles,
    store: {
      saveReport: (value) => {
        saved.push({ ...value, reportId: 'rpt_aaaaaaaaaaaaaaaa' });
        return Promise.resolve('rpt_aaaaaaaaaaaaaaaa');
      },
      saveCandidate: unused,
      saveAdvisorMessage: unused,
      reviewOf: unused,
      saveFindings: unused,
      saveProposal: unused,
    },
    span: { start: unused },
    checkpoint: {
      load: () => Promise.resolve(steps),
      save: (id, data) => {
        steps[id] = data;
        return Promise.resolve();
      },
    },
  };
  const job: JobContext = {
    jobId: 'job_aaaaaaaaaaaaaaaa',
    projectId: set.projectId,
    workspaceId: 'wsp_aaaaaaaaaaaaaaaa',
    kind: 'report',
    input: { kind: 'report', scenarioSetId: set.scenarioSetId },
    tags: [`fixture:${scenario}`],
    baseVersionId: set.versionId,
    basis: null,
    requirementRev: null,
    requirement: null,
    policy,
    proposal: null,
    baseline: null,
    destinationHeadVersionId: null,
    attempt: 1,
    attemptDeadline: '2026-12-24T00:00:00.000Z',
    jobDeadline: '2026-12-24T00:00:00.000Z',
    remaining: { llmCalls: 2, repairs: options.repairs ?? 2, searchEvaluations: 0 },
    checkpoint: options.checkpoint ?? {},
    config: {},
    signal: { aborted: false, addEventListener: () => {}, removeEventListener: () => {} },
  };
  const events: PipelineEvent[] = [];
  const run = createReportPipeline(prompts)(job, deps);
  let outcome: JobOutcome | undefined;
  while (!outcome) {
    const next = await run.next();
    if (next.done) outcome = next.value;
    else events.push(next.value);
  }
  const detail = (): DecisionReportDetail => decisionReportDetailSchema.parse(saved[0]);
  return { outcome, events, requests, saved, steps, detail };
}

const g8 = (events: PipelineEvent[]) =>
  events.flatMap((e) => (e.type === 'gate' && e.data.gate === 'G8' ? [e.data.status] : []));
const plain = (value: DecisionReportDetail) =>
  value.narrative.segments
    .map((s) => (s.kind === 'text' ? s.text : s.kind === 'metric' ? s.display : ''))
    .join('');

describe('AID-01 decision report', () => {
  it('the stored runs are the ones the fixture set names', () => {
    for (const option of set.options) {
      const from = computed.find((o) => o.optionKey === option.optionId);
      expect(option.verdict).toBe(from?.result?.valid ? from.result.verdict.overall : null);
    }
  });

  it('AID-FR-03 the I1 surge set passes G8 for every option', async () => {
    const { outcome, events, requests, detail } = await report('surge-3x');
    expect(outcome).toEqual({
      status: 'succeeded',
      result: { type: 'report', id: 'rpt_aaaaaaaaaaaaaaaa' },
    });
    expect(g8(events)).toEqual(['pass']);
    expect(requests).toHaveLength(1);
    const { prosCons, status, missingDimensions, comparison, narrative } = detail();
    expect(status).toBe('complete');
    expect(comparison).toEqual(set.comparison);
    for (const { optionId } of set.options) {
      const own = prosCons.filter((p) => p.optionId === optionId);
      expect(own.map((p) => p.polarity).sort()).toEqual(['con', 'pro']);
      for (const { rendered } of own) {
        expect(rendered.segments.some((s) => s.kind === 'citation')).toBe(true);
      }
    }
    expect(narrative.withheldClaims).toBe(0);
    // A risk has its own place, so the text does not say it again.
    const risk = {
      kind: 'text',
      text: 'Keep the service stateless, so that tasks can be added without moving sessions.',
    };
    expect(detail().risks).toMatchObject([{ segments: [risk, { kind: 'citation' }] }]);
    expect(narrative.segments).not.toContainEqual(risk);
    // What nobody covered is named, not passed over.
    expect(missingDimensions).toContainEqual({ optionId: 'C', dimension: 'costStep' });
    expect(missingDimensions).not.toContainEqual({ optionId: 'C', dimension: 'resizeDowntime' });
  });

  it('AID-FR-02 the decision and its saving are stored values linked to both runs', async () => {
    const { detail } = await report('surge-3x');
    const value = detail();
    expect(plain(value)).toMatch(
      /^No option meets every target\. The closest is 3× resized\..*Next step: replace API Gateway with an Application Load Balancer\. The next step saves \$7,125\.60 a month compared with 3× resized\./,
    );
    const saving = value.narrative.segments.find(
      (s) => s.kind === 'metric' && s.display === '$7,125.60',
    );
    expect(saving).toMatchObject({
      links: [
        { runId: 'run_cccccccccccccccc', pointer: '/cost/totalMicroUsd' },
        { runId: 'run_dddddddddddddddd', pointer: '/cost/totalMicroUsd' },
      ],
    });
  });

  it('a missing con is repaired, naming the option and the rule only', async () => {
    const { outcome, events, requests, detail } = await report('edge-missing-con');
    expect(outcome.status).toBe('succeeded');
    expect(g8(events)).toEqual(['repaired']);
    expect(requests.map((r) => r.repair ?? false)).toEqual([false, true]);
    expect(requests[1]?.messages[1]?.content).toContain('"code":"missing_con"');
    expect(requests[1]?.messages[1]?.content).not.toContain('Service tasks can be added');
    expect(detail().status).toBe('complete');
  });

  it('AID-FR-04 a report that still fails G8 is degraded and keeps the decision', async () => {
    const { outcome, events, requests, detail } = await report('edge-missing-con-exhausted');
    expect(outcome).toMatchObject({ status: 'degraded', result: { type: 'report' } });
    expect(g8(events)).toEqual(['degraded']);
    expect(requests).toHaveLength(3);
    const value = detail();
    expect(value).toMatchObject({ status: 'degraded', prosCons: [] });
    expect(value.comparison).toEqual(set.comparison);
    expect(plain(value)).toMatch(/^No option meets every target\./);
    expect(plain(value)).toContain('AI explanation unavailable');
  });

  it('the model sees claim IDs and subjects, never a stored value', async () => {
    const { requests } = await report('surge-3x');
    const data: Record<string, unknown> = JSON.parse(
      requests[0]!.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length),
    );
    expect(JSON.stringify(data['claims'])).not.toMatch(/"(?:value|operand|comparator|formula)"/);
    expect(JSON.stringify(requests[0]!.messages).length / 4).toBeLessThan(50_000);
  });

  it('a retry after a crash returns the saved report instead of writing another', async () => {
    const first = await report('surge-3x');
    const again = await report('surge-3x', { checkpoint: first.steps });
    expect(again.outcome).toEqual(first.outcome);
    expect([again.saved.length, again.requests.length]).toEqual([0, 0]);
  });

  it('a missing price is named instead of a winner or a next step', async () => {
    const withheld: ScenarioSet = {
      ...set,
      comparison: {
        ...set.comparison,
        outcome: 'withheld',
        noFit: null,
        withheld: {
          reason: 'UNPRICED',
          priceIssues: [
            { code: 'E_PRICE_MISSING', item: 'ALB hours', nodeId: 'lb', message: 'No price' },
          ],
        },
      },
    };
    const { detail } = await report('surge-3x', { stored: withheld });
    expect(plain(detail())).toMatch(
      /^No recommendation: a price is missing.*Missing: ALB hours \(Load balancer\)\./,
    );
    expect(plain(detail())).not.toMatch(/Recommended|Next step/);
  });

  it('with every option blocked, no model is asked and the reasons are shown', async () => {
    const blocked: ScenarioSet = {
      ...set,
      options: set.options.slice(0, 1).map((o) => ({
        ...o,
        runId: null,
        verdict: null,
        blocked: {
          ruleId: 'V3',
          message: 'The gateway uses usage plans',
          factIds: [],
          attempted: { kind: 'scaling', nodeId: 'db' },
          requirementRev: null,
        },
      })),
      comparison: { ...set.comparison, outcome: 'all_blocked', noFit: null, deltas: [] },
    };
    const { requests, detail } = await report('surge-3x', { stored: blocked });
    expect(requests).toHaveLength(0);
    expect(plain(detail())).toMatch(/^Every option is blocked\..*usage plans/);
  });

  describe('AIA-12 · every option ruled out by a requirement', () => {
    const figures = { totalMicroUsd: 200, systemMaxRps: 50, e2eMs: 10 };
    const decide = (change: (s: ScenarioSet) => void) => {
      const policySet = scenarioSetSchema.parse(apiFixture('scenario-set.compare-policy.json'));
      const [a, b] = policySet.options;
      Object.assign(a!, { ...figures, kind: 'baseline', verdict: 'FEASIBLE', totalMicroUsd: 100 });
      Object.assign(b!, { ...figures, kind: 'swapped', verdict: 'INFEASIBLE' });
      policySet.comparison = {
        ...policySet.comparison,
        outcome: 'all_blocked',
        ranking: null,
        recommendation: null,
        deltas: [],
        eligibility: [
          { optionId: 'A', eligible: false, failedPredicates: ['flash_sale_edge'] },
          {
            optionId: 'B',
            eligible: false,
            failedPredicates: ['flash_sale_edge', 'payment_checkout', 'payment_integrity'],
          },
        ],
      };
      change(policySet);
      return renderDecision(policySet, {
        issued: [],
        runs: [],
        facts: [],
        names: { A: 'As built', B: 'DynamoDB' },
      })
        .map((x) => (x.kind === 'text' ? x.text : ''))
        .join('');
    };

    it('says to keep the design when nothing does better, and names each reason once', () => {
      const text = decide(() => {});
      expect(text).toMatch(/^Keep the current design: DynamoDB would not make it faster/);
      expect(text).toContain('a flash sale needs a rate limit or waiting room at the entry');
      expect(text.match(/taking payments needs/g)).toHaveLength(1);
      expect(text).toContain('remove it in the Requirements tab');
      expect(text).not.toMatch(/_|Every option is blocked/);
    });

    it.each<[string, (s: ScenarioSet) => void]>([
      ['is cheaper', (s) => void (s.options[1]!.totalMicroUsd = 50)],
      ['carries more', (s) => void (s.options[1]!.systemMaxRps = 99)],
      ['is faster', (s) => void (s.options[1]!.e2eMs = 5)],
      ['has no known cost', (s) => void (s.options[1]!.totalMicroUsd = null)],
      ['breaks fewer rules', (s) => void (s.comparison.eligibility[1]!.failedPredicates = [])],
    ])('does not say to keep it when the other one %s', (_name, change) => {
      expect(decide(change)).toMatch(/^None of these can be recommended yet/);
    });

    it('has words for every rule that can rule a design out', () => {
      const ids = [
        ...knowledge.capabilities.map((c) => c.predicateId),
        ...knowledge.rules.filter((r) => r.level !== 'SHOULD').map((r) => r.predicateId),
      ];
      expect(ids.filter((id) => !(id in REASONS))).toEqual([]);
    });
  });

  it('a recommendation is the stored one', () => {
    const policySet = scenarioSetSchema.parse(apiFixture('scenario-set.compare-policy.json'));
    const text = renderDecision(policySet, {
      issued: [],
      runs: [],
      facts: [],
      names: { A: 'Single-AZ', B: 'Multi-AZ' },
    });
    expect(text).toEqual([{ kind: 'text', text: 'Recommended: Multi-AZ.' }]);
  });
});
