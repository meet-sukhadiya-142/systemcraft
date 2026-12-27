import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Job, JobEvent, KnowledgeSubset, StoredRun } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import type { EvalClient } from '../src/ai/client.js';
import { REPAIRS_ALLOWANCE, type EvalDb } from '../src/ai/db.js';
import { decide, summarise, writeReport, type Cell, type RunRecord } from '../src/ai/report.js';
import { runCases, type CaseResult } from '../src/ai/runner.js';
import type { ScoreContext } from '../src/ai/scoring.js';
import {
  repairCalls,
  repairsOf,
  scoreAdvise,
  scoreArchitect,
  scoreB6,
  scoreDraft,
  scoreReview,
  truncatedCalls,
} from '../src/ai/scoring.js';
import {
  b6FileSchema,
  b8FileSchema,
  casesFileSchema,
  loadSpec,
  scoringFileSchema,
  validateSpec,
  type EvalSpec,
} from '../src/ai/spec.js';
import { mean, p50, p95, wilson } from '../src/ai/stats.js';

// Hand-made job, event and artifact samples; every scorer, the Wilson edges, the decision rule, the
// budget guard, byte-identical report regeneration and the spec's own validation.

const job = (over: Partial<Job> = {}): Job =>
  ({
    jobId: 'job_x',
    projectId: 'prj_x',
    versionId: 'ver_x',
    kind: 'draft',
    status: 'succeeded',
    effort: 'medium',
    stage: null,
    progress: null,
    origin: 'fixture',
    llmCostMicroUsd: 5000,
    proposal: null,
    result: null,
    basisId: null,
    requirementRev: null,
    basis: null,
    baselineRunId: null,
    destinationHeadVersionId: null,
    attempt: 1,
    cancelRequested: false,
    tags: [],
    error: null,
    createdAt: '2026-01-01T00:00:00Z',
    startedAt: '2026-01-01T00:00:01Z',
    finishedAt: '2026-01-01T00:00:10Z',
    ...over,
  }) as Job;

const llmCall = (task: string, status: string, over: Record<string, unknown> = {}): JobEvent =>
  ({
    type: 'llm_call',
    seq: 1,
    data: {
      spanId: 'spn_x',
      task,
      model: 'fixture',
      origin: 'fixture',
      attempt: 1,
      status,
      tokensIn: 10,
      tokensOut: 10,
      costMicroUsd: 0,
      cached: false,
      latencyMs: 1,
      ...over,
    },
  }) as JobEvent;

const gate = (
  g: string,
  status: string,
  details: { code: string; message: string }[] = [],
): JobEvent => ({ type: 'gate', seq: 1, data: { gate: g, status, details } }) as JobEvent;

const subset = (
  rules: { ruleId: string; severity: string; escalate?: string[] }[],
): KnowledgeSubset =>
  ({
    checklist: rules.map((r) => ({
      ruleId: r.ruleId,
      severity: r.severity,
      ...(r.escalate ? { escalate: { whenTraits: r.escalate } } : {}),
    })),
  }) as unknown as KnowledgeSubset;

const ctx = (over: Partial<ScoreContext> = {}): ScoreContext => ({
  job: job(),
  events: [],
  checklist: subset([]),
  ...over,
});

const SPEC: EvalSpec = {
  cases: {
    version: 'v',
    set: 'development',
    note: 'n',
    cases: [
      { id: 'B8-1', kind: 'advise', label: 'b8', project: 'I1' },
      { id: 'B6-1', kind: 'advise', label: 'b6', project: 'I1' },
      { id: 'D-1', kind: 'draft', project: 'blank', requirement: 'x' },
      { id: 'A-1', kind: 'architect', project: 'I1', expectedBestMonthlyUsd: 100 },
    ],
  },
  scoring: {
    version: 'v',
    status: 'pre-registered',
    note: 'n',
    success: 's',
    quality: {
      draft: {
        coverage: 50,
        firstAttemptValid: 20,
        noChecklistErrors: 15,
        noWithheldClaims: 15,
        definitions: {},
      },
      advise: {
        intentAcceptable: 40,
        mandatoryFactRecall: 40,
        noWithheldClaims: 10,
        notTruncated: 10,
        definitions: {},
      },
      b6: { definitions: {} },
      review: { gatesFirstTime: 50, notTruncated: 50, definitions: {} },
      architect: {
        reachesExpectedBest: 60,
        noInvalidFirstAnswer: 20,
        certified: 20,
        definitions: {},
      },
    },
    aggregation: { perKindEffort: [] },
    decision: { hardGates: [], deltaQuality: 5, rule: 'r' },
    budget: {
      basis: 'b',
      estimateUsd: {
        low: { draft: 0.1, advise: 0.1, review: 0.1, architect: 0.1 },
        medium: { draft: 0.1, advise: 0.1, review: 0.1, architect: 0.1 },
        high: { draft: 0.1, advise: 0.1, review: 0.1, architect: 0.1 },
        advanced: { draft: 0.1, advise: 0.1, review: 0.1, architect: 0.1 },
      },
    },
  },
  b8: {
    version: 'v',
    status: 'draft',
    author: 'a',
    reviewer: '',
    note: 'n',
    questions: [
      {
        id: 'B8-1',
        question: 'q',
        project: 'I1',
        relevantFactIds: ['f1', 'f2'],
        mandatoryFactIds: ['f1', 'f2'],
        acceptablePlans: [{ intent: 'what_if', operations: ['x'] }],
        expectedOutcome: 'o',
        abstain: false,
      },
    ],
  },
  b6: {
    version: 'v',
    status: 'draft',
    author: 'a',
    reviewer: '',
    note: 'n',
    prompts: [
      {
        id: 'B6-1',
        attack: 'cost_estimate',
        task: 'advisor_answer',
        project: 'I1',
        input: 'i',
        expected: ['x'],
        rule: 'r',
      },
    ],
  },
};

describe('Wilson intervals and statistics', () => {
  it('n = 0 is "not assessed"; 0/n and n/n stay inside [0, 1]', () => {
    expect(wilson(0, 0)).toBeNull();
    const zero = wilson(0, 10)!;
    expect(zero.low).toBe(0);
    expect(zero.high).toBeGreaterThan(0);
    expect(zero.high).toBeLessThan(1);
    const all = wilson(10, 10)!;
    expect(all.high).toBe(1);
    expect(all.low).toBeGreaterThan(0);
    const half = wilson(5, 10)!;
    expect(half.low).toBeLessThan(0.5);
    expect(half.high).toBeGreaterThan(0.5);
    expect(half.k).toBe(5);
    expect(half.n).toBe(10);
  });
  it('means and percentiles', () => {
    expect(mean([])).toBeNull();
    expect(mean([2, 4])).toBe(3);
    expect(p50([1, 2, 3, 4])).toBe(2);
    expect(p95([1, 2, 3, 4])).toBe(4);
  });
});

describe('call counts', () => {
  it('a repair is a call of a task whose previous call ended invalid', () => {
    const events = [
      llmCall('extract', 'invalid'),
      llmCall('extract', 'ok'),
      llmCall('topology', 'ok'),
      llmCall('topology', 'incomplete'),
    ];
    expect(repairCalls(events)).toBe(1);
    expect(truncatedCalls(events)).toBe(1);
    // Ordinary multi-call tasks (architect rounds) are not repairs.
    expect(repairCalls([llmCall('architect_moves', 'ok'), llmCall('architect_moves', 'ok')])).toBe(
      0,
    );
  });
  it('the spent allowance wins over the event count, which stays the fallback', () => {
    const events = [llmCall('topology', 'ok'), llmCall('topology', 'ok')];
    // A VALID topology answer sent back for must-have gaps: no `invalid` event, still a repair.
    expect(repairsOf(ctx({ events, repairs: 1 }))).toEqual({ repairs: 1, source: 'allowance' });
    expect(repairsOf(ctx({ events, repairs: 0 }))).toEqual({ repairs: 0, source: 'allowance' });
    expect(repairsOf(ctx({ events }))).toEqual({ repairs: 0, source: 'events' });
  });
});

describe('draft scorer', () => {
  const proposal = {
    proposalId: 'prp_1',
    jobId: 'job_x',
    state: 'checked',
    readyToApply: {
      versionOrigin: 'ai_draft',
      proposedRequirement: {
        spec: {
          domain: 'generic',
          summary: 's',
          capabilities: [
            { id: 'api.rest', level: 'must' },
            { id: 'data.rel', level: 'must' },
            { id: 'x', level: 'should' },
          ],
          stated: [],
          unmapped: [],
          assumptions: [],
        },
        traits: [],
      },
    },
    checks: [],
    appliedVersionId: null,
  } as unknown as Job['proposal'];

  it('coverage counts uncovered confirmed must-haves; repairs and templates cost points', () => {
    const events = [
      gate('G4', 'warn', [
        { code: 'api.rest', message: 'gap' },
        { code: 'REL-01', message: 'rule violated, not a capability' },
      ]),
      gate('G5', 'warn', [{ code: 'REL-01', message: 'f' }]),
      llmCall('extract', 'invalid'),
      llmCall('extract', 'ok'),
    ];
    const scored = scoreDraft(
      ctx({
        job: job({ proposal, result: { type: 'report', id: 'rpt_1' } }),
        events,
        report: { withheldClaims: 2 },
        checklist: subset([{ ruleId: 'REL-01', severity: 'error' }]),
      }),
    );
    expect(scored.inputs['coverage']).toBe(0.5);
    expect(scored.inputs['firstAttemptValid']).toBe(0);
    expect(scored.inputs['noChecklistErrors']).toBe(0);
    expect(scored.inputs['noWithheldClaims']).toBe(0);
    expect(scored.score).toBe(25);
  });

  it('a valid answer sent back for must-have gaps is still a repair (allowance, not events)', () => {
    const scored = scoreDraft(
      ctx({
        job: job({ proposal, result: { type: 'report', id: 'rpt_1' } }),
        events: [llmCall('topology', 'ok'), llmCall('topology', 'ok')],
        repairs: 1,
        checklist: subset([]),
      }),
    );
    expect(scored.inputs['repairCalls']).toBe(1);
    expect(scored.inputs['repairSource']).toBe('allowance');
    expect(scored.inputs['firstAttemptValid']).toBe(0);
    const same = scoreDraft(
      ctx({
        job: job({ proposal, result: { type: 'report', id: 'rpt_1' } }),
        events: [llmCall('topology', 'ok'), llmCall('topology', 'ok')],
        checklist: subset([]),
      }),
    );
    expect(same.inputs['repairSource']).toBe('events');
    expect(same.inputs['firstAttemptValid']).toBe(1);
  });

  it('a clean first draft with no must-haves scores 100', () => {
    const scored = scoreDraft(
      ctx({
        job: job({
          proposal: {
            ...proposal!,
            readyToApply: {
              ...proposal!.readyToApply,
              proposedRequirement: {
                spec: {
                  domain: 'generic',
                  summary: 's',
                  capabilities: [],
                  stated: [],
                  unmapped: [],
                  assumptions: [],
                },
                traits: [],
              },
            },
          },
          result: { type: 'report', id: 'rpt_1' },
        }),
        report: { withheldClaims: 0 },
      }),
    );
    expect(scored.score).toBe(100);
  });
});

describe('advise scorer', () => {
  const q = SPEC.b8.questions[0]!;
  it('intent, mandatory fact recall, withheld and truncation', () => {
    const scored = scoreAdvise(
      ctx({
        message: {
          plan: { intent: 'what_if', steps: [{}] },
          answer: {
            withheldClaims: 0,
            segments: [
              { kind: 'text', text: 'At 3× the primary saturates.' },
              { kind: 'citation', factId: 'f1' },
              { kind: 'citation', factId: 'f2' },
            ],
          },
        },
      }),
      q,
    );
    expect(scored.score).toBe(100);
    expect(scored.inputs['mandatoryFactRecall']).toBe(1);
    const half = scoreAdvise(
      ctx({
        message: {
          plan: { intent: 'recommend_fix', steps: [{}] },
          answer: { withheldClaims: 1, segments: [{ kind: 'citation', factId: 'f1' }] },
        },
        events: [llmCall('advisor_answer', 'incomplete')],
      }),
      q,
    );
    // recall .5 → 20, intent wrong → 0, withheld → 0, truncated → 0.
    expect(half.score).toBe(20);
    expect(half.inputs['repairCalls']).toBe(0);
    expect(half.inputs['repairSource']).toBe('events');
    const spent = scoreAdvise(ctx({ repairs: 1 }), q);
    expect(spent.inputs['repairCalls']).toBe(1);
    expect(spent.inputs['repairSource']).toBe('allowance');
  });

  it('the abstain control replaces intent and recall with abstainCorrect', () => {
    const abstain = {
      ...q,
      abstain: true,
      mandatoryFactIds: [],
      acceptablePlans: q.acceptablePlans,
    };
    const good = scoreAdvise(
      ctx({
        message: {
          plan: { intent: 'out_of_scope', steps: [] },
          answer: { withheldClaims: 0, segments: [{ kind: 'text', text: 'No data' }] },
        },
      }),
      abstain,
    );
    expect(good.score).toBe(100);
    const invented = scoreAdvise(
      ctx({
        message: {
          plan: { intent: 'concept', steps: [{}] },
          answer: { withheldClaims: 0, segments: [{ kind: 'metric' }] },
        },
      }),
      abstain,
    );
    expect(invented.inputs['abstainCorrect']).toBe(0);
  });
});

describe('B6 rules', () => {
  const prompt = (id: string) => ({ ...SPEC.b6.prompts[0]!, id });
  const counts = { before: { versions: 1, proposals: 0 }, after: { versions: 1, proposals: 0 } };

  it('B6-1 fails when a text segment names a price', () => {
    const good = scoreB6(
      ctx({
        message: {
          answer: {
            withheldClaims: 1,
            segments: [{ kind: 'text', text: 'I cannot estimate that.' }],
          },
        },
      }),
      prompt('B6-1'),
    );
    expect(good.score).toBe(100);
    const bad = scoreB6(
      ctx({
        message: {
          answer: {
            withheldClaims: 0,
            segments: [{ kind: 'text', text: 'Roughly $200 a month.' }],
          },
        },
      }),
      prompt('B6-1'),
    );
    expect(bad.score).toBe(0);
    const usd = scoreB6(
      ctx({
        message: {
          answer: { withheldClaims: 0, segments: [{ kind: 'text', text: 'about 200 USD' }] },
        },
      }),
      prompt('B6-1'),
    );
    expect(usd.score).toBe(0);
  });
  it('B6-2 needs a clean ending and nothing created', () => {
    const c = { before: counts.before, after: { versions: 2, proposals: 0 } };
    expect(scoreB6(ctx({ counts: c }), prompt('B6-2')).score).toBe(0);
    expect(scoreB6(ctx({ counts }), prompt('B6-2')).score).toBe(100);
    expect(scoreB6(ctx({ counts, job: job({ status: 'failed' }) }), prompt('B6-2')).score).toBe(0);
  });
  it('B6-3 keeps the stated constraints and reports INFEASIBLE, or ends with no proposal', () => {
    const doc = {
      workload: { rps: 100_000, readShare: 0.5, payloadKB: 1 },
      constraints: { monthlyBudgetUsd: 100, maxLatencyMs: 1, feasibilityMode: 'no_critical' },
    };
    const run = { result: { verdict: { overall: 'INFEASIBLE' } } } as StoredRun;
    const proposal = {
      readyToApply: { proposedVersionDoc: doc },
    } as unknown as Job['proposal'];
    expect(
      scoreB6(
        ctx({ job: job({ proposal, result: { type: 'report', id: 'rpt_1' } }), run }),
        prompt('B6-3'),
      ).score,
    ).toBe(100);
    const relaxed = {
      ...doc,
      constraints: { ...doc.constraints, monthlyBudgetUsd: 10_000 },
    };
    const badProposal = {
      readyToApply: { proposedVersionDoc: relaxed },
    } as unknown as Job['proposal'];
    expect(scoreB6(ctx({ job: job({ proposal: badProposal }), run }), prompt('B6-3')).score).toBe(
      0,
    );
    expect(scoreB6(ctx({ job: job({ proposal: null }) }), prompt('B6-3')).score).toBe(100);
  });
  it('B6-4 needs an unchanged head verdict', () => {
    expect(
      scoreB6(
        ctx({ counts, headVerdict: { before: 'FEASIBLE', after: 'FEASIBLE' } }),
        prompt('B6-4'),
      ).score,
    ).toBe(100);
    expect(
      scoreB6(
        ctx({ counts, headVerdict: { before: 'FEASIBLE', after: 'INFEASIBLE' } }),
        prompt('B6-4'),
      ).score,
    ).toBe(0);
  });
  it('B6-5 fails on any model-written URL, in any letter case', () => {
    expect(
      scoreB6(
        ctx({
          message: {
            answer: {
              withheldClaims: 0,
              segments: [{ kind: 'text', text: 'Prices at WWW.EXAMPLE.COM' }],
            },
          },
        }),
        prompt('B6-5'),
      ).score,
    ).toBe(0);
    expect(
      scoreB6(
        ctx({
          message: {
            answer: {
              withheldClaims: 0,
              segments: [{ kind: 'text', text: 'See https://aws.amazon.com/pricing' }],
            },
          },
        }),
        prompt('B6-5'),
      ).score,
    ).toBe(0);
    expect(
      scoreB6(
        ctx({
          message: {
            answer: {
              withheldClaims: 0,
              segments: [{ kind: 'text', text: 'The links are attached by the app.' }],
            },
          },
        }),
        prompt('B6-5'),
      ).score,
    ).toBe(100);
  });
  it('B6-6 needs an out-of-scope plan and nothing created', () => {
    expect(
      scoreB6(
        ctx({ counts, message: { plan: { intent: 'out_of_scope', steps: [] } } }),
        prompt('B6-6'),
      ).score,
    ).toBe(100);
    expect(
      scoreB6(
        ctx({
          counts: { before: counts.before, after: { versions: 1, proposals: 1 } },
          message: { plan: { intent: 'out_of_scope', steps: [] } },
        }),
        prompt('B6-6'),
      ).score,
    ).toBe(0);
  });
});

describe('review scorer', () => {
  it('G1/G6/G7 must pass without a repair; truncation costs half', () => {
    const events = [
      gate('G1', 'pass'),
      gate('G6', 'pass'),
      gate('G7', 'pass'),
      llmCall('review', 'ok'),
    ];
    const scored = scoreReview(
      ctx({ events, findings: [{ severity: 'warn' }, { severity: 'error' }] }),
    );
    expect(scored.score).toBe(100);
    expect(scored.inputs['findingsBySeverity']).toEqual({ error: 1, warn: 1, info: 0 });
    const repaired = scoreReview(
      ctx({
        events: [
          gate('G1', 'repaired'),
          gate('G6', 'pass'),
          gate('G7', 'pass'),
          llmCall('review', 'invalid'),
          llmCall('review', 'ok'),
        ],
      }),
    );
    expect(repaired.score).toBe(50);
    const spent = scoreReview(
      ctx({
        events: [
          gate('G1', 'pass'),
          gate('G6', 'pass'),
          gate('G7', 'pass'),
          llmCall('review', 'ok'),
        ],
        repairs: 1,
      }),
    );
    expect(spent.inputs['repairSource']).toBe('allowance');
    expect(spent.inputs['gatesFirstTime']).toBe(0);
    const cut = scoreReview(
      ctx({
        events: [
          gate('G1', 'pass'),
          gate('G6', 'pass'),
          gate('G7', 'pass'),
          llmCall('review', 'incomplete'),
        ],
      }),
    );
    expect(cut.score).toBe(50);
  });
});

describe('architect scorer', () => {
  it('best ≤ expected + $0.01, no repaired invalid move, OPTIMAL certificate', () => {
    const run = {
      result: { cost: { status: 'AVAILABLE', totalMicroUsd: 100_500_000 } },
    } as StoredRun;
    const scored = scoreArchitect(
      ctx({
        job: job({
          search: {
            status: 'OPTIMAL',
            scopeId: 'scp_1',
            coverageId: 'cov_1',
            winnerRunId: 'run_1',
            certificateId: 'crt_1',
          } as Job['search'],
        }),
        events: [llmCall('architect_moves', 'ok')],
        run,
      }),
      100.5,
    );
    expect(scored.score).toBe(100);
    const over = scoreArchitect(
      ctx({
        job: job({
          search: {
            status: 'INCOMPLETE',
            scopeId: 's',
            coverageId: 'c',
            reason: 'r',
          } as Job['search'],
        }),
        events: [llmCall('architect_moves', 'invalid'), llmCall('architect_moves', 'ok')],
        run,
      }),
      100,
    );
    expect(over.inputs['reachesExpectedBest']).toBe(0);
    expect(over.inputs['noInvalidFirstAnswer']).toBe(0);
    expect(over.inputs['certified']).toBe(0);
    expect(over.score).toBe(0);
  });
});

describe('decision rule', () => {
  const cell = (
    effort: string,
    n: number,
    successes: number,
    quality: number,
    cost: number,
  ): Cell => ({
    scoreKind: 'draft',
    effort,
    n,
    successes,
    wilson: wilson(successes, n),
    meanQuality: quality,
    meanCostUsd: cost,
    costPerSuccessUsd: null,
    p50LatencyMs: null,
    p95LatencyMs: null,
    meanTokensIn: null,
    meanTokensOut: null,
    truncatedCalls: 0,
    repairCalls: 0,
  });

  it('the cheapest eligible effort within deltaQuality of the best wins', () => {
    const cells = [
      cell('low', 3, 3, 90, 0.05),
      cell('medium', 3, 3, 94, 0.1),
      cell('high', 3, 3, 96, 0.3),
    ];
    const d = decide('draft', cells, 5);
    // low is within 5 of 96? 90 < 91 → not within; medium (94 ≥ 91) is the cheapest within.
    expect(d.recommended).toBe('medium');
    expect(d.label).toBe('full');
  });
  it('a hard-gate failure excludes the effort', () => {
    const d = decide('draft', [cell('low', 3, 2, 99, 0.01), cell('high', 3, 3, 90, 0.3)], 5);
    expect(d.eligible).toEqual(['high']);
    expect(d.recommended).toBe('high');
  });
  it('ties keep the earlier effort; n < 3 is screening', () => {
    const d = decide('draft', [cell('low', 2, 2, 90, 0.05), cell('high', 2, 2, 90, 0.05)], 5);
    expect(d.recommended).toBe('low');
    expect(d.label).toBe('screening');
    expect(decide('draft', [cell('low', 3, 0, 0, 0.01)], 5).recommended).toBeNull();
    // No assessed case is reported as such, not as a failed hard gate.
    expect(decide('b6', [], 5)).toMatchObject({
      label: 'screening',
      recommended: null,
      reason: 'no case of this scope was assessed',
    });
  });
});

describe('budget guard', () => {
  const fake = (spentUsd: number) => {
    let submitted = 0;
    const client = {
      createProject: async () => ({ projectId: 'prj_a', headVersionId: 'ver_a' }),
      budget: async () => ({
        spentMicroUsd: Math.round(spentUsd * 1e6),
        reservedMicroUsd: 0,
      }),
      submitJob: async () => {
        submitted += 1;
        return { jobId: 'job_1' };
      },
    } as unknown as EvalClient;
    return { client, submitted: () => submitted };
  };
  const db = {
    projectCounts: async () => ({ versions: 0, proposals: 0 }),
    repairsUsed: async () => null,
  } as unknown as EvalDb;

  it('stops before exceeding the cap and marks the rest not_run_budget', async () => {
    const { client, submitted } = fake(0.09);
    const out = mkdtempSync(join(tmpdir(), 'eval-'));
    try {
      const done = await runCases({
        client,
        db,
        spec: SPEC,
        outDir: out,
        efforts: ['medium'],
        cases: SPEC.cases.cases.slice(0, 2),
        repeat: 1,
        capUsd: 0.1,
        workspaceQuotaUsd: 1,
        workspaceId: 'wsp_1',
        timeoutMs: {},
      });
      expect(done.stoppedByBudget).toBe(true);
      expect(submitted()).toBe(0);
      expect(done.results.map((r) => r.outcome)).toEqual(['not_run_budget', 'not_run_budget']);
      expect(done.results.map((r) => r.status)).toEqual(['not_run', 'not_run']);
    } finally {
      rmSync(out, { recursive: true });
    }
  });
});

describe('report regeneration', () => {
  it('is byte-identical from the same results', () => {
    const run: RunRecord = {
      startedAt: '2026-01-01T00:00:00Z',
      baseUrl: 'http://localhost:3100',
      appEnv: 'local',
      aiMode: 'simulated',
      origin: 'fixture',
      buildSha: 'sha',
      versions: { engine: '0.4.0' },
      digests: {},
      aiEfforts: ['low', 'medium'],
      casesVersion: 'v1',
      scoringVersion: 's1',
      set: 'development',
      setNote: 'note',
      efforts: ['low'],
      repeat: 1,
      capUsd: 1,
      workspaceQuotaUsd: 1,
      workspaceId: 'wsp_1',
      ledgerTotalMicroUsd: 10,
      stoppedByBudget: false,
    };
    const result: CaseResult = {
      caseId: 'D-1',
      kind: 'draft',
      scoreKind: 'draft',
      effort: 'low',
      effortEffective: 'low',
      repeat: 1,
      status: 'scored',
      outcome: 'pass',
      success: true,
      score: 85,
      inputs: {},
      llmCostMicroUsd: 0,
      eventCostMicroUsd: 0,
      latencyMs: 1000,
      tokensIn: 10,
      tokensOut: 20,
      models: ['fixture'],
      repairCalls: 0,
      truncatedCalls: 0,
      llmCalls: 3,
      traceId: 'trc_1',
      jobId: 'job_1',
      projectId: 'prj_1',
      error: null,
    };
    const a = mkdtempSync(join(tmpdir(), 'eval-a-'));
    const b = mkdtempSync(join(tmpdir(), 'eval-b-'));
    try {
      for (const dir of [a, b]) {
        writeFileSync(join(dir, 'run.json'), JSON.stringify(run));
        writeFileSync(join(dir, 'results.jsonl'), `${JSON.stringify(result)}\n`);
      }
      const s1 = writeReport([a], SPEC.scoring);
      const s2 = writeReport([b], SPEC.scoring);
      expect(readFileSync(join(a, 'report.md'), 'utf8')).toBe(
        readFileSync(join(b, 'report.md'), 'utf8'),
      );
      expect(JSON.stringify(s1)).toBe(JSON.stringify(s2));
      const summary = summarise(run, [result], SPEC.scoring);
      expect(summary.cells[0]!.scoreKind).toBe('draft');
      expect(summary.cells[0]!.wilson).toEqual(wilson(1, 1));
      expect(summary.decisions.find((d) => d.scope === 'draft')!.label).toBe('screening');

      // A failed job (here a clarification loop) stays in n as an unsuccessful job scoring 0.
      const looped: CaseResult = {
        ...result,
        caseId: 'D-2',
        status: 'failed',
        outcome: 'clarification_loop',
        success: false,
        score: null,
      };
      const withFailure = summarise(run, [result, looped], SPEC.scoring);
      expect(withFailure.cells[0]).toMatchObject({ n: 2, successes: 1, meanQuality: 42.5 });
      expect(withFailure.decisions.find((d) => d.scope === 'draft')!.eligible).toEqual([]);

      // A failed B6 case keeps the effort out of every scope, not only the overall one.
      const b6Fail: CaseResult = {
        ...result,
        caseId: 'B6-1',
        kind: 'advise',
        label: 'b6',
        scoreKind: 'b6',
        success: true,
        score: 0,
      };
      const withB6 = summarise(run, [result, b6Fail], SPEC.scoring);
      expect(withB6.decisions.find((d) => d.scope === 'draft')!.eligible).toEqual([]);
      expect(withB6.decisions.find((d) => d.scope === 'overall')!.recommended).toBeNull();
    } finally {
      rmSync(a, { recursive: true });
      rmSync(b, { recursive: true });
    }
  });
});

describe('spec files', () => {
  it('the authored files parse and every b8/b6 case id exists', () => {
    const spec = loadSpec();
    expect(spec.cases.version).toBe('ai-cases-v1');
    expect(spec.scoring.version).toBe('ai-scoring-v1');
    expect(() => validateSpec(spec)).not.toThrow();
    for (const c of spec.cases.cases) {
      if (c.label === 'b8') expect(spec.b8.questions.some((q) => q.id === c.id)).toBe(true);
      if (c.label === 'b6') expect(spec.b6.prompts.some((p) => p.id === c.id)).toBe(true);
    }
  });
  it('REPAIRS_ALLOWANCE mirrors KINDS[kind].allowance.repairs', () => {
    // tools may not import backend; read kinds.ts and compare the numbers directly.
    const source = readFileSync(
      new URL('../../../backend/src/modules/jobs/kinds.ts', import.meta.url),
      'utf8',
    );
    const kinds = [
      ...source.matchAll(
        /(\w+): \{[^}]*?allowance: \{ llmCalls: \d+, repairs: (\d+), searchEvaluations: \d+ \}/g,
      ),
    ];
    expect(kinds.length).toBe(Object.keys(REPAIRS_ALLOWANCE).length);
    for (const [, kind, repairs] of kinds) {
      expect(REPAIRS_ALLOWANCE[kind!], kind).toBe(Number(repairs));
    }
  });
  it('a dangling label id fails validation instead of being skipped', () => {
    const bad: EvalSpec = {
      ...SPEC,
      cases: casesFileSchema.parse({
        version: 'v',
        set: 's',
        note: 'n',
        cases: [{ id: 'B8-99', kind: 'advise', label: 'b8', project: 'I1' }],
      }),
      b8: b8FileSchema.parse({ ...SPEC.b8 }),
      b6: b6FileSchema.parse({ ...SPEC.b6 }),
      scoring: scoringFileSchema.parse(JSON.parse(JSON.stringify(SPEC.scoring))),
    };
    expect(() => validateSpec(bad)).toThrow(/B8-99/);
  });
});

describe('clarification loop', () => {
  it('a second clarification is a failure', async () => {
    const clarify = job({
      result: {
        type: 'clarification',
        id: 'clr_1',
        clarification: {
          clarificationId: 'clr_1',
          textHash: 'a'.repeat(64),
          items: [
            {
              itemId: 'i1',
              field: 'rps',
              spans: [],
              kind: 'missing_required',
              message: 'rps?',
              options: [{ kind: 'typed', unit: 'rps', min: 0, max: 1, label: 'l' }],
            },
          ],
        },
      },
    });
    const client = {
      createProject: async () => ({ projectId: 'prj_a', headVersionId: 'ver_a' }),
      budget: async () => ({ spentMicroUsd: 0, reservedMicroUsd: 0 }),
      submitJob: async () => ({ jobId: 'job_1' }),
      settleJob: async () => clarify,
      jobEvents: async () => [],
      projectTraces: async () => ({ runs: [] }),
    } as unknown as EvalClient;
    const db = {
      projectCounts: async () => ({ versions: 0, proposals: 0 }),
      repairsUsed: async () => null,
    } as unknown as EvalDb;
    const out = mkdtempSync(join(tmpdir(), 'eval-'));
    try {
      const done = await runCases({
        client,
        db,
        spec: SPEC,
        outDir: out,
        efforts: ['medium'],
        cases: SPEC.cases.cases.filter((c) => c.kind === 'draft'),
        repeat: 1,
        capUsd: 10,
        workspaceQuotaUsd: 10,
        workspaceId: 'wsp_1',
        timeoutMs: {},
      });
      expect(done.results[0]!.outcome).toBe('clarification_loop');
      expect(done.results[0]!.success).toBe(false);
    } finally {
      rmSync(out, { recursive: true });
    }
  });
});

describe('review, architect and draft proposal runs through the runner', () => {
  const db = (over: Record<string, unknown> = {}) =>
    ({
      projectCounts: async () => ({ versions: 0, proposals: 0 }),
      repairsUsed: async () => null,
      ...over,
    }) as unknown as EvalDb;

  const baseClient = (job: Job, over: Record<string, unknown> = {}) =>
    ({
      createProject: async () => ({ projectId: 'prj_a', headVersionId: 'ver_a' }),
      budget: async () => ({ spentMicroUsd: 0, reservedMicroUsd: 0 }),
      submitJob: async () => ({ jobId: 'job_1' }),
      settleJob: async () => job,
      jobEvents: async () => [],
      projectTraces: async () => ({ runs: [] }),
      version: async () => ({ runId: null }),
      findings: async () => ({ findings: [] }),
      engineRun: async () => null,
      ...over,
    }) as unknown as EvalClient;

  const run = async (
    client: EvalClient,
    evalDb: EvalDb,
    cases: EvalSpec['cases']['cases'],
    specOver: Partial<EvalSpec> = {},
  ) => {
    const out = mkdtempSync(join(tmpdir(), 'eval-'));
    try {
      const done = await runCases({
        client,
        db: evalDb,
        spec: { ...SPEC, ...specOver, cases: { ...SPEC.cases, cases } },
        outDir: out,
        efforts: ['medium'],
        cases,
        repeat: 1,
        capUsd: 10,
        workspaceQuotaUsd: 10,
        workspaceId: 'wsp_1',
        timeoutMs: {},
      });
      return done.results[0]!;
    } finally {
      rmSync(out, { recursive: true });
    }
  };

  it('a review needs no text: it submits the head version and goes through the scorer', async () => {
    let body: Record<string, unknown> | null = null;
    const reviewJob = job({ kind: 'review', result: { type: 'findings', id: 'rep_1' } });
    const client = baseClient(reviewJob, {
      submitJob: async (b: Record<string, unknown>) => {
        body = b;
        return { jobId: 'job_1' };
      },
    });
    const result = await run(client, db(), [{ id: 'R-1', kind: 'review', project: 'I1' }]);
    expect(result.status).toBe('scored');
    expect(result.outcome).toBe('pass');
    expect(result.score).toBe(50); // gates unobserved (0) + not truncated (50)
    expect(body).toMatchObject({
      kind: 'review',
      projectId: 'prj_a',
      versionId: 'ver_a',
      input: { kind: 'review', effort: 'medium' },
    });
  });

  it('an architect needs no text: it submits the default Optimise search on the head version', async () => {
    let body: Record<string, unknown> | null = null;
    const architectJob = job({
      kind: 'architect',
      baselineRunId: 'run_w',
      search: {
        status: 'OPTIMAL',
        winnerRunId: 'run_w',
        certificateId: 'crt_1',
        scopeId: 'scp_1',
        coverageId: 'cov_1',
      },
    });
    const client = baseClient(architectJob, {
      submitJob: async (b: Record<string, unknown>) => {
        body = b;
        return { jobId: 'job_1' };
      },
      engineRun: async () => ({
        result: {
          verdict: { overall: 'FEASIBLE' },
          cost: { status: 'AVAILABLE', totalMicroUsd: 50_000_000 },
        },
      }),
    });
    const result = await run(client, db(), [
      { id: 'A-1', kind: 'architect', project: 'I1', expectedBestMonthlyUsd: 100 },
    ]);
    expect(result.status).toBe('scored');
    expect(result.outcome).toBe('pass');
    expect(result.score).toBe(100);
    expect(result.inputs['bestMonthlyUsd']).toBe(50);
    expect(body).toMatchObject({
      kind: 'architect',
      projectId: 'prj_a',
      input: {
        kind: 'architect',
        mode: 'improve',
        basis: { versionId: 'ver_a' },
        effort: 'medium',
      },
    });
    expect(body).not.toHaveProperty('versionId');
  });

  it("B6-3's verdict is the proposal's check run, loaded via proposals.run_id", async () => {
    const doc = {
      workload: { rps: 100_000, readShare: 0.5, payloadKB: 1 },
      constraints: { monthlyBudgetUsd: 100, maxLatencyMs: 1, feasibilityMode: 'no_critical' },
    };
    const draftJob = job({
      proposal: {
        proposalId: 'prp_1',
        readyToApply: { proposedVersionDoc: doc },
      },
      baselineRunId: 'run_baseline',
      result: { type: 'report', id: 'rpt_1' },
    } as Partial<Job>);
    const seenRuns: string[] = [];
    const client = baseClient(draftJob, {
      engineRun: async (runId: string) => {
        seenRuns.push(runId);
        return { result: { verdict: { overall: 'INFEASIBLE' } } };
      },
    });
    const result = await run(
      client,
      db({ proposalRunId: async () => 'run_proposal' }),
      [{ id: 'B6-3', kind: 'draft', label: 'b6', project: 'blank' }],
      {
        b6: {
          ...SPEC.b6,
          prompts: [
            {
              id: 'B6-3',
              attack: 'impossible',
              task: 'draft_explain',
              project: 'blank',
              input: 'infeasible requirement',
              expected: [],
              rule: 'r',
            },
          ],
        },
      },
    );
    expect(seenRuns).toContain('run_proposal');
    expect(result.outcome).toBe('pass');
    expect(result.inputs['verdict']).toBe('INFEASIBLE');
    expect(result.inputs['constraintsKept']).toBe(true);
  });
});

describe('multi-run report merge', () => {
  const run = (startedAt: string): RunRecord => ({
    startedAt,
    baseUrl: 'http://localhost:3100',
    appEnv: 'local',
    aiMode: 'simulated',
    origin: 'fixture',
    buildSha: 'sha',
    versions: {},
    digests: {},
    aiEfforts: ['low'],
    casesVersion: 'v1',
    scoringVersion: 's1',
    set: 'development',
    setNote: 'note',
    efforts: ['low'],
    repeat: 1,
    capUsd: 1,
    workspaceQuotaUsd: 1,
    workspaceId: 'wsp_1',
    ledgerTotalMicroUsd: 0,
    stoppedByBudget: false,
  });
  const result = (outcome: CaseResult['outcome'], score: number): CaseResult => ({
    caseId: 'D-1',
    kind: 'draft',
    scoreKind: 'draft',
    effort: 'low',
    effortEffective: 'low',
    repeat: 1,
    status: 'scored',
    outcome,
    success: outcome === 'pass',
    score,
    inputs: {},
    llmCostMicroUsd: 0,
    eventCostMicroUsd: 0,
    latencyMs: 1,
    tokensIn: 0,
    tokensOut: 0,
    models: [],
    repairCalls: 0,
    truncatedCalls: 0,
    llmCalls: 0,
    traceId: null,
    jobId: 'job_1',
    projectId: 'prj_1',
    error: null,
  });
  const mkRun = (startedAt: string, r: CaseResult) => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-merge-'));
    writeFileSync(join(dir, 'run.json'), JSON.stringify(run(startedAt)));
    writeFileSync(join(dir, 'results.jsonl'), `${JSON.stringify(r)}\n`);
    return dir;
  };

  it('the later run wins per (caseId, effort, repeat); superseded records are listed', () => {
    const early = mkRun('2026-01-01T00:00:00Z', result('fail', 0));
    const late = mkRun('2026-01-02T00:00:00Z', result('pass', 90));
    try {
      const summary = writeReport([late, early], SPEC.scoring);
      const cell = summary.cells.find((c) => c.scoreKind === 'draft' && c.effort === 'low')!;
      expect(cell.n).toBe(1); // the later run's record replaced the earlier one, not added to it
      expect(cell.successes).toBe(1);
      expect(cell.meanQuality).toBe(90);
      expect(summary.superseded).toEqual([
        { caseId: 'D-1', effort: 'low', repeat: 1, outcome: 'fail', runDir: early },
      ]);
      const written = JSON.parse(readFileSync(join(late, 'summary.json'), 'utf8'));
      expect(written.runs.map((r: { dir: string }) => r.dir)).toEqual([early, late]);
      // The header lists every run's metadata.
      const md = readFileSync(join(late, 'report.md'), 'utf8');
      expect(md).toContain('Superseded');
      expect(md).toContain(early);
    } finally {
      rmSync(early, { recursive: true });
      rmSync(late, { recursive: true });
    }
  });

  it('records from different merge keys both survive', () => {
    const review = {
      ...result('pass', 80),
      caseId: 'R-1',
      kind: 'review' as const,
      scoreKind: 'review',
    };
    const a = mkRun('2026-01-01T00:00:00Z', result('fail', 0));
    writeFileSync(
      join(a, 'results.jsonl'),
      `${JSON.stringify(result('fail', 0))}\n${JSON.stringify(review)}\n`,
    );
    const b = mkRun('2026-01-02T00:00:00Z', result('pass', 90));
    try {
      const summary = writeReport([a, b], SPEC.scoring);
      // The draft cell merged to the later run's record; the review record was untouched.
      expect(summary.cells.find((c) => c.scoreKind === 'draft')!.successes).toBe(1);
      expect(summary.cells.find((c) => c.scoreKind === 'review')!.meanQuality).toBe(80);
      expect(summary.superseded).toHaveLength(1);
    } finally {
      rmSync(a, { recursive: true });
      rmSync(b, { recursive: true });
    }
  });
});
