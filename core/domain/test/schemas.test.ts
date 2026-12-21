import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AdvisorMessage,
  AdvisorPlan,
  AppError,
  ArchitectureDoc,
  BasisRequest,
  CandidateEvent,
  Comparison,
  ComponentCard,
  CoveredRange,
  DeclaredSpace,
  EdgeRule,
  ClarificationOption,
  G0Report,
  JobInput,
  JobOutcome,
  Knowledge,
  LlmFixture,
  LlmFixtureIndex,
  MetaResponse,
  PalettePrice,
  PricedCost,
  RatesCard,
  RegimeResult,
  RunRequest,
  SaveVersionRequest,
  ScenarioBasis,
  ScenarioOption,
  ScenarioSet,
  SearchEvent,
  SearchSummary,
  SurgeRequest,
  SurgeScenarioRequest,
  SurgeSpec,
  SwapTarget,
  ValidResult,
  appErrorFromZod,
  toBasisRequest,
} from '../src/index.js';

const PROJECT_ID = 'prj_aaaaaaaaaaaaaaaa';
const VERSION_ID = 'ver_aaaaaaaaaaaaaaaa';
const RUN_ID = 'run_aaaaaaaaaaaaaaaa';
const SCOPE_ID = 'scp_aaaaaaaaaaaaaaaa';
const BASIS_ID = `bas_${'a'.repeat(52)}`;
const HASH = 'a'.repeat(64);

function i1(): ArchitectureDoc {
  return ArchitectureDoc.parse(
    JSON.parse(readFileSync(new URL('../fixtures/doc.i1.json', import.meta.url), 'utf8')),
  );
}

function docError(doc: unknown): AppError {
  const parsed = ArchitectureDoc.safeParse(doc);
  if (parsed.success) throw new Error('expected the document to be rejected');
  return appErrorFromZod(parsed.error);
}

describe('ArchitectureDoc', () => {
  it('reports more than 100 nodes as E_GRAPH_TOO_LARGE (413), ahead of a text limit', () => {
    const doc = i1();
    const template = doc.nodes[1];
    if (template === undefined) throw new Error('I1 has a gateway node');
    const nodes = Array.from({ length: 101 }, (_, index) => ({ ...template, id: `n${index}` }));
    nodes[0] = { ...template, id: 'n0', label: 'x'.repeat(61) };
    const error = docError({ ...doc, nodes });
    expect(error.code).toBe('E_GRAPH_TOO_LARGE');
    expect(error.status).toBe(413);
  });

  it('rejects duplicate node IDs with E_VALIDATION and a field pointer', () => {
    const doc = i1();
    const error = docError({ ...doc, nodes: [...doc.nodes, doc.nodes[0]] });
    expect(error.code).toBe('E_VALIDATION');
    expect(error.details.map((detail) => detail.field)).toContain(`/nodes/${doc.nodes.length}/id`);
  });

  it('points a long node label at its field with E_TEXT_LIMIT', () => {
    const doc = i1();
    const nodes = doc.nodes.map((node, index) =>
      index === 2 ? { ...node, label: 'y'.repeat(61) } : node,
    );
    const error = docError({ ...doc, nodes });
    expect(error.code).toBe('E_TEXT_LIMIT');
    expect(error.details.map((detail) => detail.field)).toEqual(['/nodes/2/label']);
  });
});

describe('SwapTarget', () => {
  it('takes queueWorker only in the edge form', () => {
    expect(SwapTarget.safeParse({ edgeId: 'app__db', target: 'queueWorker' }).success).toBe(true);
    expect(SwapTarget.safeParse({ nodeId: 'db', target: 'queueWorker' }).success).toBe(false);
    expect(SwapTarget.safeParse({ nodeId: 'db', target: 'nosql.dynamodb' }).success).toBe(true);
  });
});

describe('surge requests', () => {
  const basis = { versionId: VERSION_ID };

  it('treats 1× as an absent surge in the wire shape', () => {
    expect(SurgeRequest.safeParse({ multiplier: 1, mode: 'sustained' }).success).toBe(false);
    expect(
      SurgeRequest.safeParse({ multiplier: 3, mode: 'burst', durationSec: null }).success,
    ).toBe(false);
    expect(
      SurgeRequest.safeParse({ multiplier: 3, mode: 'sustained', durationSec: 60 }).success,
    ).toBe(false);
    expect(SurgeRequest.safeParse({ multiplier: 3, mode: 'burst', durationSec: 60 }).success).toBe(
      true,
    );
  });

  it('accepts multiplier 1 on the surge route but only a 1× basis', () => {
    const request = { projectId: PROJECT_ID, basis, multiplier: 1, mode: 'sustained' };
    expect(SurgeScenarioRequest.safeParse(request).success).toBe(true);
    const surged = { ...request, basis: { ...basis, surge: { multiplier: 2, mode: 'sustained' } } };
    expect(SurgeScenarioRequest.safeParse(surged).success).toBe(false);
  });

  it('builds the canonical basis request for every view', () => {
    const views = [
      { versionId: VERSION_ID, multiplier: 1, mode: 'burst', durationSec: 60 },
      { versionId: VERSION_ID, multiplier: 3, mode: 'sustained', durationSec: 60 },
      { versionId: VERSION_ID, multiplier: 3, mode: 'burst', durationSec: 60 },
    ] as const;
    const requests = views.map(toBasisRequest);
    expect(requests).toEqual([
      { versionId: VERSION_ID },
      { versionId: VERSION_ID, surge: { multiplier: 3, mode: 'sustained' } },
      { versionId: VERSION_ID, surge: { multiplier: 3, mode: 'burst', durationSec: 60 } },
    ]);
    for (const request of requests) {
      expect(BasisRequest.safeParse(request).success).toBe(true);
    }
  });

  it('holds every surge spec to 1–20× with durationSec (> 0) only for burst', () => {
    const surge = { kind: 'surge', multiplier: 20, mode: 'burst', durationSec: 900 };
    expect(SurgeSpec.safeParse(surge).success).toBe(true);
    expect(SurgeSpec.safeParse({ ...surge, multiplier: 0.5 }).success).toBe(false);
    expect(SurgeSpec.safeParse({ ...surge, multiplier: 21 }).success).toBe(false);
    expect(SurgeSpec.safeParse({ ...surge, durationSec: 0 }).success).toBe(false);
    expect(SurgeSpec.safeParse({ ...surge, mode: 'sustained' }).success).toBe(false);
  });
});

describe('RunRequest', () => {
  it('needs exactly one of versionId or doc, and a scenario only with doc', () => {
    const doc = i1();
    const scenario = { kind: 'surge', multiplier: 3, mode: 'sustained' };
    expect(RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID }).success).toBe(
      true,
    );
    expect(RunRequest.safeParse({ projectId: PROJECT_ID, doc, scenario }).success).toBe(true);
    expect(RunRequest.safeParse({ projectId: PROJECT_ID }).success).toBe(false);
    expect(
      RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID, doc }).success,
    ).toBe(false);
    expect(
      RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID, scenario }).success,
    ).toBe(false);
  });

  it('takes only the scenarios the engine applies: a surge or a what-if, never scaling or a swap', () => {
    const doc = i1();
    const run = (scenario: unknown) =>
      RunRequest.safeParse({ projectId: PROJECT_ID, doc, scenario }).success;
    expect(run({ kind: 'whatif', patch: { op: 'cold_cache', nodeId: 'cache' } })).toBe(true);
    expect(run({ kind: 'scaling', nodeId: 'db' })).toBe(false);
    expect(run({ kind: 'swap', nodeId: 'gw', target: 'loadBalancer.alb' })).toBe(false);
  });
});

// §3.3 results: minimal I1-shaped values for the A§11.1 invariants and the A§8.9 cost identity.

const PRICE_ISSUE = {
  code: 'E_PRICE_MISSING',
  item: 'chart.apigw',
  message: 'No rate for chart.apigw',
} as const;
const PASS = {
  check: 'throughput',
  status: 'PASS',
  actual: 1000,
  target: 1000,
  unit: 'rps',
  margin: 0,
  evidencePointer: '/regimes/baseline/entryRps/admitted',
};
const LATENCY_FAIL = {
  check: 'latency',
  status: 'FAIL',
  actual: 'unstable',
  target: 200,
  unit: 'ms',
  margin: null,
  evidencePointer: '/regimes/baseline/latency/e2eMs',
};
const BUDGET_FAIL = {
  check: 'budget',
  status: 'FAIL',
  actual: 3_341_340_879,
  target: 1_500_000_000,
  unit: 'microUSD',
  margin: -1_841_340_879,
  evidencePointer: '/cost/totalMicroUsd',
};
const BUDGET_UNAVAILABLE = {
  check: 'budget',
  status: 'UNAVAILABLE',
  reason: PRICE_ISSUE,
  target: 1_500_000_000,
  unit: 'microUSD',
};

function regime(latency: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    entryRps: { offered: 1000, admitted: 1000, shed: 0, waiting: 0 },
    nodes: {},
    edges: {},
    queues: {},
    latency: {
      e2eMs: 40.45,
      readMs: 40.45,
      writeMs: 39.44,
      hitWeightedMs: 31.36,
      confidence: 'medium',
      criticalPath: [],
      paths: [],
      criticalPathId: null,
      asyncCompletionSec: {},
      ...latency,
    },
  };
}

function costLine(microUsd: number): Record<string, unknown> {
  return {
    nodeId: 'db',
    item: 'PostgreSQL',
    elasticity: 'fixed',
    quantity: 1,
    unit: 'instance-month',
    microUsd,
    priceRefs: [
      {
        priceId: 'chart.sql.small',
        unitPriceUsd: '47.45',
        unit: 'instance-month',
        region: 'us-east-1',
        pricingModel: 'OnDemand',
        sourceUrl: 'https://aws.amazon.com/rds/postgresql/pricing/',
        retrievedAt: '2026-12-18',
        origin: 'organiser_chart',
        chartId: 'sql.small',
      },
    ],
    derivation: '1 × $47.45',
  };
}

function pricedCost(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'AVAILABLE',
    totalMicroUsd: 59_450_000,
    peakProvisionedMicroUsd: 59_450_000,
    byNode: { db: 59_450_000 },
    sharedMicroUsd: 0,
    lines: [costLine(47_450_000), costLine(12_000_000)],
    snapshot: { id: 'org-chart-2026-12-18', retrievedAt: '2026-12-18' },
    ...overrides,
  };
}

function result(cost: unknown, verdict: unknown): Record<string, unknown> {
  const { workload, constraints, settings } = i1();
  return {
    valid: true,
    inputHash: HASH,
    resultHash: HASH,
    versions: {
      engine: '1.0.0',
      catalog: 'cat',
      pricingSnapshot: settings.pricingSnapshotId,
      assumptions: 'asm',
    },
    inputs: { workload, constraints, settings },
    regimes: { baseline: regime() },
    ceilings: { systemMaxRps: 1250, breaksAtRps: 1187.5 },
    assumptionsApplied: [],
    issues: [],
    derivations: {},
    timeline: {
      horizonSec: 300,
      peakEverySec: null,
      recoveryOverlapsNextPeak: false,
      entry: [],
      queues: {},
    },
    cost,
    verdict,
  };
}

function priced(overall: string, checks: unknown[]): boolean {
  return ValidResult.safeParse(result(pricedCost(), { overall, checks })).success;
}

function unpriced(overall: string, checks: unknown[], reason: unknown = PRICE_ISSUE): boolean {
  const cost = { status: 'UNAVAILABLE', reason: PRICE_ISSUE };
  return ValidResult.safeParse(result(cost, { overall, reason, checks })).success;
}

describe('ValidResult verdict (A§8.10 precedence, A§11.1 contract invariants)', () => {
  it('a priced result is INFEASIBLE exactly when a check FAILs, otherwise FEASIBLE', () => {
    expect(priced('INFEASIBLE', [PASS, BUDGET_FAIL])).toBe(true);
    expect(priced('FEASIBLE', [PASS])).toBe(true);
    expect(priced('FEASIBLE', [PASS, BUDGET_FAIL])).toBe(false);
    expect(priced('INFEASIBLE', [PASS])).toBe(false);
  });

  it('an unpriced result is INFEASIBLE exactly when an operational check FAILs, otherwise UNAVAILABLE', () => {
    expect(unpriced('INFEASIBLE', [LATENCY_FAIL, BUDGET_UNAVAILABLE])).toBe(true);
    expect(unpriced('UNAVAILABLE', [PASS, BUDGET_UNAVAILABLE])).toBe(true);
    expect(unpriced('UNAVAILABLE', [LATENCY_FAIL, BUDGET_UNAVAILABLE])).toBe(false);
    expect(unpriced('INFEASIBLE', [PASS, BUDGET_UNAVAILABLE])).toBe(false);
  });

  it('an unpriced result has one PriceIssue on cost, budget and verdict, and ends with the unavailable budget', () => {
    expect(unpriced('UNAVAILABLE', [PASS, BUDGET_UNAVAILABLE], { ...PRICE_ISSUE, item: 'x' })).toBe(
      false,
    );
    expect(unpriced('UNAVAILABLE', [BUDGET_UNAVAILABLE, PASS])).toBe(false);
    expect(unpriced('UNAVAILABLE', [PASS])).toBe(false);
  });
});

describe('cross-field identities', () => {
  it('a priced total equals the sum of its lines and sum(byNode) + shared (A§8.9)', () => {
    expect(PricedCost.safeParse(pricedCost()).success).toBe(true);
    expect(PricedCost.safeParse(pricedCost({ totalMicroUsd: 59_450_001 })).success).toBe(false);
    expect(PricedCost.safeParse(pricedCost({ byNode: { db: 47_450_000 } })).success).toBe(false);
    expect(
      PricedCost.safeParse(pricedCost({ byNode: { db: 47_450_000 }, sharedMicroUsd: 12_000_000 }))
        .success,
    ).toBe(true);
  });

  it('criticalPathId is null or names one of the path witnesses', () => {
    const witness = {
      pathId: 'read:miss',
      class: 'read',
      branch: 'miss',
      active: true,
      nodeIds: ['gw', 'lb', 'app', 'cache', 'db'],
      edgeIds: ['gw__lb', 'lb__app', 'app__cache', 'cache__db'],
      totalMs: 40.45,
      hops: [],
    };
    const latency = (criticalPathId: string | null) =>
      RegimeResult.safeParse(regime({ paths: [witness], criticalPathId })).success;
    expect(latency('read:miss')).toBe(true);
    expect(latency(null)).toBe(true);
    expect(latency('write')).toBe(false);
  });

  it('a basis input carries exactly the basis surge (absent at 1×)', () => {
    const doc = i1();
    const surge = { kind: 'surge', multiplier: 3, mode: 'sustained' };
    const basis = (basisSurge: unknown, scenario?: unknown) =>
      ScenarioBasis.safeParse({
        basisId: BASIS_ID,
        versionId: VERSION_ID,
        docHash: HASH,
        requirementRev: null,
        surge: basisSurge,
        input: scenario === undefined ? { doc } : { doc, scenario },
        effectiveWorkload: doc.workload,
        constraints: doc.constraints,
        versions: {
          engine: '1.0.0',
          catalog: 'cat',
          pricingSnapshot: 'p',
          assumptions: 'a',
          knowledge: 'k',
        },
      }).success;
    expect(basis(null)).toBe(true);
    expect(basis(surge, surge)).toBe(true);
    expect(basis(surge)).toBe(false);
    expect(basis(null, surge)).toBe(false);
    expect(basis(surge, { ...surge, multiplier: 5 })).toBe(false);
  });
});

// §3.4 scenario sets: option patches, comparison outcomes and option references.

const EMPTY_PATCH = { moves: [], sizing: [] };
const BLOCKED = {
  ruleId: 'TR-04',
  message: 'Usage plans are required',
  factIds: ['apigw-usage-plans'],
  attempted: { kind: 'swap', nodeId: 'gw', target: 'loadBalancer.alb' },
  requirementRev: 3,
};

function option(optionId: string, kind: string, extra: Record<string, unknown> = {}) {
  return {
    optionId,
    kind,
    label: `Option ${optionId}`,
    patch: EMPTY_PATCH,
    runId: RUN_ID,
    inputHash: HASH,
    resultHash: HASH,
    verdict: 'FEASIBLE',
    totalMicroUsd: 946_140_879,
    systemMaxRps: 1250,
    e2eMs: 35.45,
    notes: [],
    ...extra,
  };
}

const BLOCKED_OPTION = option('B', 'swapped', {
  patch: null,
  runId: null,
  inputHash: null,
  resultHash: null,
  verdict: null,
  totalMicroUsd: null,
  systemMaxRps: null,
  e2eMs: null,
  blocked: BLOCKED,
});

function comparison(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    basis: {
      basisId: BASIS_ID,
      regimes: ['baseline'],
      snapshotId: 'org-chart-2026-12-18',
      constraints: i1().constraints,
      workloadHash: HASH,
    },
    outcome: 'recommended',
    deltas: [],
    eligibility: [
      { optionId: 'A', eligible: true, failedPredicates: [] },
      { optionId: 'B', eligible: false, failedPredicates: ['usage_plans'] },
    ],
    ranking: [{ optionId: 'A', rank: 1 }],
    recommendation: { optionId: 'A' },
    noFit: null,
    withheld: null,
    sensitivity: null,
    ...overrides,
  };
}

function scenarioSet(options: unknown[], overrides: Record<string, unknown> = {}): boolean {
  const doc = i1();
  return ScenarioSet.safeParse({
    scenarioSetId: 'scn_aaaaaaaaaaaaaaaa',
    projectId: PROJECT_ID,
    versionId: VERSION_ID,
    basis: {
      basisId: BASIS_ID,
      versionId: VERSION_ID,
      docHash: HASH,
      requirementRev: 3,
      surge: null,
      input: { doc },
      effectiveWorkload: doc.workload,
      constraints: doc.constraints,
      versions: {
        engine: '1.0.0',
        catalog: 'cat',
        pricingSnapshot: 'p',
        assumptions: 'a',
        knowledge: 'k',
      },
    },
    kind: 'swap',
    spec: { kind: 'swap', nodeId: 'gw', target: 'loadBalancer.alb' },
    options,
    comparison: comparison(),
    createdAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  }).success;
}

describe('ScenarioSet', () => {
  it('stores a baseline with an empty patch and a blocked option with none', () => {
    expect(scenarioSet([option('A', 'baseline'), BLOCKED_OPTION])).toBe(true);
  });

  it('gives a null patch exactly to blocked and saved_version options', () => {
    expect(ScenarioOption.safeParse(option('A', 'baseline', { patch: null })).success).toBe(false);
    expect(ScenarioOption.safeParse({ ...BLOCKED_OPTION, patch: EMPTY_PATCH }).success).toBe(false);
    expect(
      ScenarioOption.safeParse(option('C', 'saved_version', { patch: null, versionId: VERSION_ID }))
        .success,
    ).toBe(true);
  });

  it('sets recommendation, withheld, noFit and ranking only for their outcomes', () => {
    expect(Comparison.safeParse(comparison()).success).toBe(true);
    expect(Comparison.safeParse(comparison({ outcome: 'no_fit' })).success).toBe(false);
    expect(
      Comparison.safeParse(comparison({ outcome: 'all_blocked', recommendation: null })).success,
    ).toBe(false);
  });

  it('never ranks or recommends a blocked option, and recommends only an eligible FEASIBLE one', () => {
    const options = [option('A', 'baseline'), BLOCKED_OPTION];
    const ranked = comparison({ ranking: [{ optionId: 'B', rank: 1 }] });
    expect(scenarioSet(options, { comparison: ranked })).toBe(false);
    expect(scenarioSet([option('A', 'baseline', { verdict: 'INFEASIBLE' }), BLOCKED_OPTION])).toBe(
      false,
    );
    expect(scenarioSet(options, { kind: 'surge' })).toBe(false);
  });
});

// §3.5 search: pure outputs, continuation and covered ranges.

const COUNTS = {
  evaluated: 2,
  duplicate: 0,
  excluded: 0,
  boundPruned: 0,
  unresolved: 0,
  unexplored: 2,
};
const CONTINUATION = {
  scopeId: SCOPE_ID,
  spaceDigest: HASH,
  policyDigest: HASH,
  versions: {
    engine: '1.0.0',
    catalog: 'cat',
    pricingSnapshot: 'p',
    assumptions: 'a',
    knowledge: 'k',
  },
  slice: 1,
  cursor: { branchId: 'b', index: 2 },
  frontier: [],
  covered: [{ branchId: 'b', from: 0, to: 2, slice: 1 }],
  incumbent: null,
  unresolved: [],
  counts: COUNTS,
  remaining: { evaluations: 0 },
};

describe('search records', () => {
  it('B10-01 interrupted: a continuation exactly when INCOMPLETE and resumable', () => {
    const summary = (overrides: Record<string, unknown>) =>
      SearchSummary.safeParse({
        scopeId: SCOPE_ID,
        status: 'INCOMPLETE',
        counts: COUNTS,
        stopReason: 'work_cap',
        continuation: CONTINUATION,
        ...overrides,
      }).success;
    expect(summary({})).toBe(true);
    expect(summary({ continuation: undefined })).toBe(false);
    expect(summary({ stopReason: 'unpriced' })).toBe(false);
    expect(summary({ stopReason: 'unpriced', continuation: undefined })).toBe(true);
    expect(summary({ status: 'OPTIMAL', stopReason: undefined })).toBe(false);
  });

  it('a covered range never ends before it starts', () => {
    expect(CoveredRange.safeParse({ branchId: 'b', from: 2, to: 2, slice: 2 }).success).toBe(true);
    expect(CoveredRange.safeParse({ branchId: 'b', from: 3, to: 2, slice: 2 }).success).toBe(false);
  });

  it('pure search outputs carry no server IDs; stored candidates do', () => {
    const candidate = {
      source: 'enumerator',
      position: { branchId: 'b1', index: 0 },
      switchesOn: ['apigw_to_alb:gw'],
      sizing: [],
      inputHash: HASH,
      decision: 'kept',
      reasonCode: 'FEASIBLE_BEST',
    };
    const stored = { ...candidate, candidateId: 'cnd_aaaaaaaaaaaaaaaa' };
    expect(SearchEvent.safeParse({ kind: 'candidate', candidate }).success).toBe(true);
    expect(SearchEvent.safeParse({ kind: 'candidate', candidate: stored }).success).toBe(false);
    expect(CandidateEvent.safeParse(stored).success).toBe(true);
    const space = {
      baseInputHash: HASH,
      switches: [],
      sizing: [],
      locks: [],
      omitted: [],
      limits: { maxTopologies: 256, maxEvaluations: 2 },
    };
    expect(DeclaredSpace.safeParse(space).success).toBe(true);
    expect(DeclaredSpace.safeParse({ ...space, scopeId: SCOPE_ID }).success).toBe(false);
  });
});

describe('EdgeRule', () => {
  it('lists at least one mode, the first being the default', () => {
    expect(EdgeRule.safeParse({ from: 'compute', to: 'cache', modes: ['sync'] }).success).toBe(
      true,
    );
    expect(EdgeRule.safeParse({ from: 'compute', to: 'cache', modes: [] }).success).toBe(false);
  });
});

describe('AppError', () => {
  it('takes the first §4 status by default and only a listed alternative', () => {
    expect(new AppError('E_ACCESS_DENIED', 'wrong code').status).toBe(401);
    expect(new AppError('E_ACCESS_DENIED', 'no permission', { status: 403 }).status).toBe(403);
    expect(() => new AppError('E_ACCESS_DENIED', 'bad', { status: 404 })).toThrow(TypeError);
  });

  it('builds the §4 envelope only for HTTP codes', () => {
    expect(new AppError('E_NOT_FOUND', 'missing').toEnvelope()).toEqual({
      code: 'E_NOT_FOUND',
      message: 'missing',
      details: [],
      nodeId: null,
      edgeId: null,
    });
    expect(() => new AppError('E_CYCLE', 'engine issue').toEnvelope()).toThrow(TypeError);
  });
});

// AI modules (09, 11) review of §3.6–§3.8 (errata 2026-12-21): AI artefacts, knowledge cards and job records.
describe('AI and job contracts', () => {
  const getCards = { tool: 'getCards', cardIds: ['nosql'] };

  it('takes exactly one getCards step for a concept question (A§10.6)', () => {
    expect(AdvisorPlan.safeParse({ intent: 'concept', steps: [getCards] }).success).toBe(true);
    expect(AdvisorPlan.safeParse({ intent: 'concept', steps: [] }).success).toBe(false);
    expect(AdvisorPlan.safeParse({ intent: 'concept', steps: [getCards, getCards] }).success).toBe(
      false,
    );
  });

  it('asks for confirmation exactly when G0 raises items, and resolves a typed answer without a span', () => {
    const span = {
      inputId: 'in-1',
      span: [0, 11],
      value: 300,
      unit: 'ms',
      percentile: 99,
      candidateFields: ['maxLatencyMs'],
      binding: null,
    };
    const clarification = {
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
      textHash: HASH,
      items: [
        {
          itemId: 'item-1',
          field: 'maxLatencyMs',
          spans: [[0, 11]],
          kind: 'unsupported_target',
          message: 'P99 targets are not modelled',
          options: [{ kind: 'typed', unit: 'ms', min: 1, max: 60_000, label: 'Mean latency' }],
        },
      ],
    };
    const asked = { spans: [span], resolved: [], missing: [], conflicts: [], clarification };
    expect(G0Report.safeParse({ ...asked, status: 'needs_confirmation' }).success).toBe(true);
    expect(G0Report.safeParse({ ...asked, status: 'pass' }).success).toBe(false);
    const answered = {
      spans: [{ ...span, binding: { field: 'maxLatencyMs', by: 'user' } }],
      resolved: [{ name: 'maxLatencyMs', value: 250, unit: 'ms', span: null, origin: 'user' }],
      missing: [],
      conflicts: [],
      status: 'pass',
      clarification: null,
    };
    expect(G0Report.safeParse(answered).success).toBe(true);
  });

  it('1.1.0 is additive: a 1.0.0 G0 report still parses, with no profile defaults', () => {
    const report = {
      spans: [],
      resolved: [{ name: 'rps', value: 2000, unit: 'rps', span: [0, 9], origin: 'draft' }],
      missing: [],
      conflicts: [],
      status: 'pass',
      clarification: null,
    };
    expect(G0Report.parse(report).assumed).toEqual([]);
  });

  it('lists profile defaults as assumed, binds a per-sink input to its subject and offers one field per candidate', () => {
    const report = G0Report.parse({
      spans: [],
      resolved: [
        {
          name: 'rateLimitRps',
          value: 500,
          unit: 'rps',
          span: [4, 11],
          origin: 'draft',
          subject: 'payment_provider',
        },
      ],
      assumed: [{ name: 'maxLatencyMs', value: 300, unit: 'ms', origin: 'profile_default' }],
      missing: [],
      conflicts: [],
      status: 'pass',
      clarification: null,
    });
    expect(report.assumed.map((input) => input.origin)).toEqual(['profile_default']);
    expect(report.resolved[0]?.subject).toBe('payment_provider');
    expect(
      G0Report.safeParse({ ...report, assumed: [{ ...report.assumed[0], origin: 'user' }] })
        .success,
    ).toBe(false);
    const option = {
      kind: 'use_span',
      spanIndex: 0,
      field: 'asyncTargetSec',
      label: 'Use as queue age',
    };
    expect(ClarificationOption.parse(option)).toEqual(option);
  });

  it('pins versions on an assistant message only (A§12.5)', () => {
    const message = {
      messageId: 'msg_aaaaaaaaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaaaaaaaa',
      versionId: VERSION_ID,
      createdAt: '2026-12-21T10:00:00.000Z',
    };
    const versions = { knowledge: 'k1', prompt: 'advisor_answer@v1' };
    expect(AdvisorMessage.safeParse({ ...message, role: 'assistant', versions }).success).toBe(
      true,
    );
    expect(AdvisorMessage.safeParse({ ...message, role: 'assistant' }).success).toBe(false);
    expect(AdvisorMessage.safeParse({ ...message, role: 'user', question: 'Why?' }).success).toBe(
      true,
    );
  });

  it('limits card aliases and rejects one equal to another card ID', () => {
    const card = (cardId: string, aliases: string[]) => ({
      cardId,
      kind: 'component',
      family: 'cache',
      variants: ['cache.redis'],
      title: 'Cache',
      aliases,
      profile: 'In-memory cache',
      facts: [],
      author: 'E1',
      reviewer: 'E3',
      version: '1.0.0',
      lastChecked: '2026-12-21',
    });
    const knowledge = (cards: unknown[]) => ({
      version: 'k1',
      digest: HASH,
      cards,
      traits: [],
      rules: [],
      capabilities: [],
      dimensionSets: [],
      profiles: [],
      referenceSystems: [],
      checklist: [],
      judgement: [],
    });
    const nineAliases = Array.from({ length: 9 }, (_, index) => `alias ${index}`);
    expect(ComponentCard.safeParse(card('cache', nineAliases)).success).toBe(false);
    expect(ComponentCard.safeParse(card('cache', ['Redis'])).success).toBe(false);
    expect(
      Knowledge.safeParse(knowledge([card('cache', ['redis']), card('queue', [])])).success,
    ).toBe(true);
    expect(
      Knowledge.safeParse(knowledge([card('cache', ['queue']), card('queue', [])])).success,
    ).toBe(false);
  });

  it('parses an ok LLM fixture only with its task output and routes index keys to scenario IDs', () => {
    const fixture = {
      match: { task: 'advisor_plan', scenarioId: 'flash-sale', promptVersion: 'advisor_plan@v1' },
      status: 'ok',
      response: { intent: 'out_of_scope', steps: [] },
      usage: null,
    };
    expect(LlmFixture.safeParse(fixture).success).toBe(true);
    expect(LlmFixture.safeParse({ ...fixture, response: { intent: 'chat' } }).success).toBe(false);
    expect(
      LlmFixture.safeParse({ ...fixture, status: 'invalid', response: '{"intent":' }).success,
    ).toBe(true);
    expect(LlmFixture.safeParse({ ...fixture, status: 'blocked' }).success).toBe(false);
    const index = { [`text:${HASH}`]: 'flash-sale', 'architect:default': 'i1' };
    expect(LlmFixtureIndex.safeParse(index).success).toBe(true);
    expect(LlmFixtureIndex.safeParse({ 'alternatives:default': 'i1' }).success).toBe(false);
  });

  it('limits job questions like a requirement and types job errors with registered codes', () => {
    const question = (text: string) =>
      JobInput.safeParse({ kind: 'advise', question: text, basis: { versionId: VERSION_ID } });
    expect(question('Why is the database critical?').success).toBe(true);
    expect(question('').success).toBe(false);
    const tooLong = question('x'.repeat(2_001));
    if (tooLong.success) throw new Error('expected a question over 2,000 code points to fail');
    expect(appErrorFromZod(tooLong.error).code).toBe('E_TEXT_LIMIT');
    const outcome = { status: 'blocked', result: null };
    const blocked = { code: 'E_BUDGET_BLOCKED', message: 'No headroom' };
    expect(JobOutcome.safeParse({ ...outcome, error: blocked }).success).toBe(true);
    expect(
      JobOutcome.safeParse({ ...outcome, error: { ...blocked, code: 'E_OOPS' } }).success,
    ).toBe(false);
  });

  it('takes model rates as decimal strings, never floats (§2 Money)', () => {
    const rate = {
      inputUsdPerMTok: '0.80',
      outputUsdPerMTok: '4.00',
      source: 'litellm:model_info',
      confirmedAt: '2026-12-21',
    };
    const card = (inputUsdPerMTok: unknown) => ({
      version: 'rates-1',
      estimateOverheadTokens: 2048,
      models: { 'Hack-C-haiku-5-5': { rate: { ...rate, inputUsdPerMTok }, billingBound: null } },
      hardCaps: null,
      proxyHeaders: null,
    });
    expect(RatesCard.safeParse(card('0.80')).success).toBe(true);
    expect(RatesCard.safeParse(card(0.8)).success).toBe(false);
  });
});

// Editor and results (04, 05) review of §5 and §7 (errata 2026-12-21): API request and response shapes.
describe('API contracts', () => {
  it('requires clientRev and inputOrigins on a save (A§11.3)', () => {
    const save = { parentId: VERSION_ID, clientRev: 3, doc: i1(), inputOrigins: {} };
    const without = (key: string) =>
      Object.fromEntries(Object.entries(save).filter(([field]) => field !== key));
    expect(SaveVersionRequest.safeParse(save).success).toBe(true);
    expect(SaveVersionRequest.safeParse(without('clientRev')).success).toBe(false);
    expect(SaveVersionRequest.safeParse(without('inputOrigins')).success).toBe(false);
  });

  it('sets routesVerified to null exactly in simulated mode', () => {
    const meta = {
      appEnv: 'preview',
      role: 'all',
      aiMode: 'simulated',
      reviewAutoRun: true,
      routesVerified: null,
      build: { sha: '3f1c2ab', builtAt: '2026-12-20T17:40:00.000Z' },
      versions: {
        engine: '1.0.0',
        catalog: 'cat-1',
        pricingSnapshot: 'org-chart-2026-12-18',
        assumptions: 'asm-1',
        knowledge: 'kb-1',
        prompts: 'pr-1',
      },
      digests: { catalog: HASH, pricing: HASH, assumptions: HASH, knowledge: HASH },
    };
    expect(MetaResponse.safeParse(meta).success).toBe(true);
    expect(MetaResponse.safeParse({ ...meta, routesVerified: false }).success).toBe(false);
    expect(MetaResponse.safeParse({ ...meta, aiMode: 'live' }).success).toBe(false);
    expect(MetaResponse.safeParse({ ...meta, aiMode: 'live', routesVerified: false }).success).toBe(
      true,
    );
  });

  it('prices a tiered palette row or names its missing prices, and labels a usage-priced one', () => {
    const tiered = {
      variant: 'rdbms.postgres',
      tier: 'sql.small',
      basis: '730 h, single-AZ instance, storage excluded',
      monthlyMicroUsd: 47450000,
      sources: [],
    };
    const missing = { ...tiered, monthlyMicroUsd: null, missingPriceIds: ['chart.sql.small'] };
    const usage = {
      variant: 'apiGateway.http',
      tier: null,
      basis: 'usage-priced: per 1M requests',
      monthlyMicroUsd: null,
      sources: [],
    };
    expect(PalettePrice.safeParse(tiered).success).toBe(true);
    expect(PalettePrice.safeParse(missing).success).toBe(true);
    expect(PalettePrice.safeParse(usage).success).toBe(true);
    expect(PalettePrice.safeParse({ ...tiered, monthlyMicroUsd: null }).success).toBe(false);
    expect(PalettePrice.safeParse({ ...missing, monthlyMicroUsd: 47450000 }).success).toBe(false);
  });
});
