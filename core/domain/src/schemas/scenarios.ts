import { z } from 'zod';
import { basisIdSchema, idSchema, slugSchema } from '../ids.js';
import {
  ceilingSchema,
  engineResultSchema,
  healthSchema,
  measuredCheckSchema,
  priceIssueSchema,
  regimeSchema,
} from './engine.js';
import {
  type ArchitectureDoc,
  constraintsSchema,
  engineInputSchema,
  moveIdSchema,
  scenarioSpecSchema,
  surgeSpecSchema,
  swapTargetSchema,
  tierIdSchema,
  workloadSchema,
} from './graph.js';
import { policyContextSchema, searchLockSchema } from './knowledge.js';

// CONTRACTS §3.4 scenarios and comparisons, §3.5 optimiser and search, and the §5.7 and §5.12 routes (module 12).

const hash = z.string().regex(/^[0-9a-f]{64}$/, 'Expected a SHA-256');
const microUsd = z.number().int();
const count = z.number().int().min(0);
const unboundedNumber = z.union([z.number(), z.literal('unbounded')]);

// ── Basis (§3.4) ──────────────────────────────────────────────────────────────────────────────

const surgeMultiplier = z.number().gt(1).lte(20);
export const surgeRequestSchema = z.union([
  z.strictObject({ multiplier: surgeMultiplier, mode: z.literal('sustained') }),
  z.strictObject({
    multiplier: surgeMultiplier,
    mode: z.literal('burst'),
    durationSec: z.number().positive().optional(),
  }),
]);
export type SurgeRequest = z.infer<typeof surgeRequestSchema>;

/** The version and the surge the user is looking at; absent surge = 1×. */
export const basisRequestSchema = z
  .strictObject({ versionId: idSchema('ver'), surge: surgeRequestSchema.optional() })
  .meta({ id: 'BasisRequest' });
export type BasisRequest = z.infer<typeof basisRequestSchema>;

/** The one builder of a basis request, so two tabs at the same load send identical bases. */
export function toBasisRequest(view: {
  versionId: string;
  multiplier: number;
  mode: 'sustained' | 'burst';
  durationSec?: number | undefined;
}): BasisRequest {
  if (view.multiplier === 1) return { versionId: view.versionId };
  return {
    versionId: view.versionId,
    surge:
      view.mode === 'burst'
        ? {
            multiplier: view.multiplier,
            mode: 'burst',
            ...(view.durationSec === undefined ? {} : { durationSec: view.durationSec }),
          }
        : { multiplier: view.multiplier, mode: 'sustained' },
  };
}

export const scenarioVersionsSchema = z.strictObject({
  engine: z.string(),
  catalog: z.string(),
  pricingSnapshot: z.string(),
  assumptions: z.string(),
  knowledge: z.string(),
});
export type ScenarioVersions = z.infer<typeof scenarioVersionsSchema>;

/** Content-addressed: every scenario, comparison and Architect run forks from one of these. */
export const scenarioBasisSchema = z
  .strictObject({
    basisId: basisIdSchema,
    versionId: idSchema('ver'),
    docHash: hash,
    requirementRev: z.number().int().min(1).nullable(),
    surge: surgeSpecSchema.nullable(),
    input: engineInputSchema,
    effectiveWorkload: workloadSchema,
    constraints: constraintsSchema,
    versions: scenarioVersionsSchema,
  })
  .meta({ id: 'ScenarioBasis' });
export type ScenarioBasis = z.infer<typeof scenarioBasisSchema>;

// ── Moves and sizing (§3.5) ───────────────────────────────────────────────────────────────────

export const moveSchema = z
  .strictObject({
    moveId: moveIdSchema,
    targetIds: z.array(slugSchema).max(20),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  })
  .meta({ id: 'Move' });
export type Move = z.infer<typeof moveSchema>;

export const moveErrorSchema = z.strictObject({
  code: z.enum(['E_MOVE_PRECONDITION', 'E_MOVE_BLOCKED', 'E_MOVE_UNKNOWN']),
  moveId: moveIdSchema,
  message: z.string(),
  ruleId: z.string().optional(),
});
export type MoveError = z.infer<typeof moveErrorSchema>;

export const isMoveError = (value: ArchitectureDoc | MoveError): value is MoveError =>
  'code' in value;

const sizingFields = {
  tier: tierIdSchema.optional(),
  replicas: count.optional(),
  shards: count.optional(),
  partitions: count.optional(),
  provisionedUnits: z
    .strictObject({ read: z.number().optional(), write: z.number().optional() })
    .optional(),
  consumers: count.optional(),
};
export const sizingValuesSchema = z.strictObject(sizingFields);
export type SizingValues = z.infer<typeof sizingValuesSchema>;
export const sizingChoiceSchema = z
  .strictObject({ nodeId: slugSchema, ...sizingFields })
  .meta({ id: 'SizingChoice' });
export type SizingChoice = z.infer<typeof sizingChoiceSchema>;

export const failedCheckSchema = measuredCheckSchema
  .extend({ status: z.literal('FAIL') })
  .meta({ id: 'FailedCheck' });
export type FailedCheck = z.infer<typeof failedCheckSchema>;

export const sizingTargetSchema = z.strictObject({
  regimes: z.array(regimeSchema),
  feasibilityMode: constraintsSchema.shape.feasibilityMode,
  enforceBudget: z.boolean(),
  locks: z.array(searchLockSchema),
});
export type SizingTarget = z.infer<typeof sizingTargetSchema>;

const sizedInput = { input: engineInputSchema, inputHash: hash };
/** Always carries a valid as-built configuration, never relabelled feasible. */
export const sizingResultSchema = z
  .strictObject({
    status: z.enum(['OPTIMAL', 'FEASIBLE_CANDIDATE', 'NO_SOLUTION', 'INCOMPLETE', 'UNPRICED']),
    asBuilt: z.strictObject(sizedInput),
    best: z.strictObject({ ...sizedInput, costMicroUsd: microUsd.nullable() }).nullable(),
    failed: z.array(failedCheckSchema),
    limiting: z.array(failedCheckSchema).optional(),
    priceIssues: z.array(priceIssueSchema).optional(),
    coverage: z.enum(['complete', 'partial']),
    reason: z.string().optional(),
  })
  .meta({ id: 'SizingResult' });
export type SizingResult = z.infer<typeof sizingResultSchema>;

// ── Options and comparisons (§3.4) ────────────────────────────────────────────────────────────

export const optionKindSchema = z.enum([
  'baseline',
  'stressed',
  'survival',
  'vertical',
  'horizontal',
  'hybrid',
  'swapped',
  'swapped_sized',
  'saved_version',
  'next_action',
]);
export type OptionKind = z.infer<typeof optionKindSchema>;

export const optionPatchSchema = z.strictObject({
  moves: z.array(moveSchema),
  sizing: z.array(sizingChoiceSchema),
});
export type OptionPatch = z.infer<typeof optionPatchSchema>;

export const sizingOutcomeSchema = z.strictObject({
  status: sizingResultSchema.shape.status,
  coverage: sizingResultSchema.shape.coverage,
  failed: z.array(failedCheckSchema),
});
export type SizingOutcome = z.infer<typeof sizingOutcomeSchema>;

export const blockedOptionSchema = z
  .strictObject({
    ruleId: z.string(),
    message: z.string(),
    factIds: z.array(z.string()),
    attempted: scenarioSpecSchema,
    requirementRev: z.number().int().min(1).nullable(),
    /** Set by compare when the target basis pins another requirement revision. */
    stale: z.boolean().optional(),
  })
  .meta({ id: 'BlockedOption' });
export type BlockedOption = z.infer<typeof blockedOptionSchema>;

export const optionRefSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('version'), versionId: idSchema('ver') }),
    z.strictObject({
      kind: z.literal('scenario_option'),
      scenarioSetId: idSchema('scn'),
      optionId: z.string().min(1).max(20),
    }),
  ])
  .meta({ id: 'OptionRef' });
export type OptionRef = z.infer<typeof optionRefSchema>;

/** `compare()` input: a resolved document, or a blocked option that is never evaluated or ranked. */
export type OptionInput = {
  optionKey: string;
  kind: OptionKind;
  label: string;
  ref: OptionRef;
  /** The saved version `patch` builds on, and the changes that turn it into `doc`. */
  versionId?: string;
  patch?: OptionPatch | null;
} & ({ doc: ArchitectureDoc; blocked?: undefined } | { doc: null; blocked: BlockedOption });

export const nextActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('try_move'),
    nodeId: slugSchema,
    moveId: moveIdSchema,
    effectPointer: z.string(),
  }),
  z.strictObject({ kind: z.literal('run_architect') }),
]);
export type NextAction = z.infer<typeof nextActionSchema>;

const deltaFields = {
  deltaId: z.string(),
  metric: z.enum(['monthlyCost', 'systemMaxRps', 'nodeMaxRps', 'e2eMs', 'rho', 'utilisation']),
  unit: z.enum(['microUSD', 'rps', 'ms', 'ratio']),
  fromOptionId: z.string(),
  toOptionId: z.string(),
  /** Null when an operand is unavailable or a denominator is zero. */
  value: z.number().nullable(),
  formula: z.string(),
};
export const deltaSchema = z
  .strictObject({
    ...deltaFields,
    operands: z.array(z.strictObject({ runId: idSchema('run'), pointer: z.string() })),
  })
  .meta({ id: 'Delta' });
export type Delta = z.infer<typeof deltaSchema>;
const computedDeltaSchema = z.strictObject({
  ...deltaFields,
  operands: z.array(z.strictObject({ optionKey: z.string(), pointer: z.string() })),
});
export type ComputedDelta = z.infer<typeof computedDeltaSchema>;

const comparisonFields = {
  basis: z.strictObject({
    basisId: basisIdSchema,
    regimes: z.array(regimeSchema),
    snapshotId: z.string(),
    constraints: constraintsSchema,
    workloadHash: hash,
  }),
  outcome: z.enum(['recommended', 'no_fit', 'withheld', 'all_blocked']),
  eligibility: z.array(
    z.strictObject({
      optionId: z.string(),
      eligible: z.boolean(),
      failedPredicates: z.array(z.string()),
    }),
  ),
  /** Null when withheld, all blocked or no option fits. */
  ranking: z
    .array(z.strictObject({ optionId: z.string(), rank: z.number().int().min(1) }))
    .nullable(),
  recommendation: z.strictObject({ optionId: z.string() }).nullable(),
  noFit: z
    .strictObject({
      closestOptionId: z.string(),
      action: nextActionSchema,
      trials: z.array(
        z.strictObject({
          moveId: moveIdSchema,
          status: z.enum(['skipped', 'evaluated']),
          reason: z.string().optional(),
          effectPointer: z.string().optional(),
        }),
      ),
    })
    .nullable(),
  withheld: z
    .strictObject({ reason: z.literal('UNPRICED'), priceIssues: z.array(priceIssueSchema) })
    .nullable(),
  sensitivity: z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('break_even'),
        rps: z.number(),
        between: z.tuple([z.string(), z.string()]),
      }),
      z.strictObject({ kind: z.literal('none'), reason: z.string() }),
    ])
    .nullable(),
};
export const comparisonSchema = z
  .strictObject({ ...comparisonFields, deltas: z.array(deltaSchema) })
  .meta({ id: 'Comparison' });
export type Comparison = z.infer<typeof comparisonSchema>;

export const surgeOutcomeSchema = z.strictObject({
  newBottlenecks: z.array(
    z.strictObject({
      nodeId: slugSchema,
      from: healthSchema,
      to: healthSchema,
      rhoFrom: unboundedNumber,
      rhoTo: unboundedNumber,
      dimension: z.string(),
    }),
  ),
  survival: z.strictObject({
    status: z.enum(['found', 'best_found', 'not_found', 'unavailable']),
    absoluteMicroUsd: microUsd.nullable(),
    monthlyDeltaMicroUsd: microUsd.nullable(),
    windowOnlyMicroUsd: microUsd.nullable(),
    limitingFigure: z.string().optional(),
  }),
});
export type SurgeOutcome = z.infer<typeof surgeOutcomeSchema>;

export const scenarioKindSchema = z.enum(['surge', 'scaling', 'swap', 'compare']);
export type ScenarioKind = z.infer<typeof scenarioKindSchema>;

/** Pure output of `surge`, `scaling`, `swap` and `compare`: no server IDs, no run IDs, no clock. */
export const scenarioComputationSchema = z.strictObject({
  kind: scenarioKindSchema,
  basisHash: hash,
  options: z.array(
    z.strictObject({
      optionKey: z.string(),
      kind: optionKindSchema,
      label: z.string(),
      spec: scenarioSpecSchema.optional(),
      versionId: idSchema('ver').optional(),
      patch: optionPatchSchema.nullable(),
      input: engineInputSchema.nullable(),
      inputHash: hash.nullable(),
      result: engineResultSchema.nullable(),
      blocked: blockedOptionSchema.optional(),
      sizing: sizingOutcomeSchema.optional(),
      notes: z.array(z.string()),
    }),
  ),
  comparison: z.strictObject({ ...comparisonFields, deltas: z.array(computedDeltaSchema) }),
  surge: surgeOutcomeSchema.optional(),
});
export type ScenarioComputation = z.infer<typeof scenarioComputationSchema>;
export type ComputedOption = ScenarioComputation['options'][number];

export const scenarioOptionSchema = z
  .strictObject({
    optionId: z.string(),
    kind: optionKindSchema,
    label: z.string(),
    spec: scenarioSpecSchema.optional(),
    versionId: idSchema('ver').optional(),
    patch: optionPatchSchema.nullable(),
    /** Null when the option is blocked or invalid. */
    runId: idSchema('run').nullable(),
    inputHash: hash.nullable(),
    resultHash: hash.nullable(),
    verdict: z.enum(['FEASIBLE', 'INFEASIBLE', 'UNAVAILABLE']).nullable(),
    totalMicroUsd: microUsd.nullable(),
    systemMaxRps: ceilingSchema.nullable(),
    e2eMs: z.union([z.number(), z.literal('unstable')]).nullable(),
    blocked: blockedOptionSchema.optional(),
    sizing: sizingOutcomeSchema.optional(),
    notes: z.array(z.string()),
  })
  .meta({ id: 'ScenarioOption' });
export type ScenarioOption = z.infer<typeof scenarioOptionSchema>;

export const scenarioSetSchema = z
  .strictObject({
    scenarioSetId: idSchema('scn'),
    projectId: idSchema('prj'),
    versionId: idSchema('ver'),
    basis: scenarioBasisSchema,
    kind: scenarioKindSchema,
    spec: z.union([
      scenarioSpecSchema.refine((spec) => spec.kind !== 'whatif', {
        message: 'Failure tests are diagnostic runs, not scenario sets',
      }),
      z.strictObject({ optionRefs: z.array(optionRefSchema) }),
    ]),
    options: z.array(scenarioOptionSchema),
    comparison: comparisonSchema,
    surge: surgeOutcomeSchema.optional(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ScenarioSet' });
export type ScenarioSet = z.infer<typeof scenarioSetSchema>;

// ── Scenario requests (§5.7, §8) ──────────────────────────────────────────────────────────────

const projectId = idSchema('prj');
const unsurgedBasisSchema = z.strictObject({ versionId: idSchema('ver') });
/** 1 is accepted here (the baseline chip); a surged basis is not. */
const surgeFields = { multiplier: z.number().min(1).max(20) };
export const surgeScenarioRequestSchema = z
  .discriminatedUnion('mode', [
    z.strictObject({
      projectId,
      basis: unsurgedBasisSchema,
      ...surgeFields,
      mode: z.literal('sustained'),
    }),
    z.strictObject({
      projectId,
      basis: unsurgedBasisSchema,
      ...surgeFields,
      mode: z.literal('burst'),
      durationSec: z.number().positive().optional(),
    }),
  ])
  .meta({ id: 'SurgeScenarioRequest' });
export type SurgeScenarioRequest = z.infer<typeof surgeScenarioRequestSchema>;

export const scalingScenarioRequestSchema = z
  .strictObject({ projectId, basis: basisRequestSchema, nodeId: slugSchema })
  .meta({ id: 'ScalingScenarioRequest' });
export type ScalingScenarioRequest = z.infer<typeof scalingScenarioRequestSchema>;

export const swapScenarioRequestSchema = z
  .strictObject({ projectId, basis: basisRequestSchema, target: swapTargetSchema })
  .meta({ id: 'SwapScenarioRequest' });
export type SwapScenarioRequest = z.infer<typeof swapScenarioRequestSchema>;

export const compareScenarioRequestSchema = z
  .strictObject({
    projectId,
    target: basisRequestSchema,
    options: z.array(optionRefSchema).min(2).max(4),
  })
  .meta({ id: 'CompareScenarioRequest' });
export type CompareScenarioRequest = z.infer<typeof compareScenarioRequestSchema>;

/** What a pipeline asks of the `scenarios` port: the same service as the routes, bound to the job's project. */
export type ScenarioRequest =
  | {
      kind: 'surge';
      basis: BasisRequest;
      spec: { multiplier: number; mode: 'sustained' | 'burst'; durationSec?: number | undefined };
    }
  | { kind: 'scaling'; basis: BasisRequest; nodeId: string }
  | { kind: 'swap'; basis: BasisRequest; target: z.infer<typeof swapTargetSchema> }
  | { kind: 'compare'; target: BasisRequest; options: OptionRef[] };

// ── Search (§3.5, §5.12) ──────────────────────────────────────────────────────────────────────

export const MAX_SWITCHES = 8;
export const MAX_TOPOLOGIES = 256;

export const spaceRequestSchema = z.strictObject({
  preset: z.enum(['i1_ingress', 'b10_01']).optional(),
  sites: z.array(z.string().max(40)).max(100).optional(),
  locks: z.array(searchLockSchema).max(300).optional(),
});
export type SpaceRequest = z.infer<typeof spaceRequestSchema>;

const spaceFields = {
  baseInputHash: hash,
  switches: z.array(z.strictObject({ switchId: z.string(), move: moveSchema })).max(MAX_SWITCHES),
  sizing: z.array(
    z.strictObject({ nodeId: slugSchema, choices: z.array(sizingValuesSchema).min(1) }),
  ),
  locks: z.array(searchLockSchema),
  /** Declared up front, never shrunk after a timeout. */
  omitted: z.array(z.strictObject({ site: z.string(), reason: z.string() })),
  limits: z.strictObject({
    maxTopologies: z.literal(MAX_TOPOLOGIES),
    /** Per slice (one job). */
    maxEvaluations: z.number().int().min(1),
  }),
};
/** `declareSpace()` output: pure, so it has no `scopeId` yet. */
export const declaredSpaceSchema = z.strictObject(spaceFields);
export type DeclaredSpace = z.infer<typeof declaredSpaceSchema>;
export const searchSpaceSchema = z
  .strictObject({ scopeId: idSchema('scp'), ...spaceFields })
  .meta({ id: 'SearchSpace' });
export type SearchSpace = z.infer<typeof searchSpaceSchema>;

/** One topology: `b` plus one bit per switch, in declared order. */
export const branchIdSchema = z.string().regex(/^b[01]{0,8}$/);
export type BranchId = z.infer<typeof branchIdSchema>;
export const searchPositionSchema = z.strictObject({ branchId: branchIdSchema, index: count });
export type SearchPosition = z.infer<typeof searchPositionSchema>;
/** Positions `[from, to)`, settled by one job slice. */
export const coveredRangeSchema = z
  .strictObject({
    branchId: branchIdSchema,
    from: count,
    to: count,
    slice: z.number().int().min(1),
  })
  .refine((range) => range.to > range.from, { message: 'A covered range is never empty' });
export type CoveredRange = z.infer<typeof coveredRangeSchema>;

export const searchCountsSchema = z.strictObject({
  evaluated: count,
  duplicate: count,
  excluded: count,
  boundPruned: count,
  unresolved: count,
  unexplored: count,
});
export type SearchCounts = z.infer<typeof searchCountsSchema>;

export const continuationRecordSchema = z
  .strictObject({
    scopeId: idSchema('scp'),
    spaceDigest: hash,
    policyDigest: hash,
    versions: scenarioVersionsSchema,
    slice: z.number().int().min(1),
    cursor: searchPositionSchema.nullable(),
    frontier: z.array(
      z.strictObject({ branchId: branchIdSchema, floorMicroUsd: microUsd.nullable() }),
    ),
    covered: z.array(coveredRangeSchema),
    incumbent: z
      .strictObject({ inputHash: hash, position: searchPositionSchema, costMicroUsd: microUsd })
      .nullable(),
    unresolved: z.array(
      z.strictObject({
        inputHash: hash,
        position: searchPositionSchema,
        priceIssues: z.array(priceIssueSchema),
      }),
    ),
    counts: searchCountsSchema,
    remaining: z.strictObject({ evaluations: count }),
  })
  .meta({ id: 'ContinuationRecord' });
export type ContinuationRecord = z.infer<typeof continuationRecordSchema>;

export const candidateEventSchema = z
  .strictObject({
    candidateId: idSchema('cnd'),
    source: z.enum(['enumerator', 'agent', 'pinned']),
    /** Absent only for an agent proposal outside the scope. */
    position: searchPositionSchema.optional(),
    switchesOn: z.array(z.string()),
    sizing: z.array(sizingChoiceSchema),
    inputHash: hash,
    resultHash: hash.optional(),
    decision: z.enum(['kept', 'rejected', 'duplicate', 'pruned', 'unresolved', 'invalid']),
    reasonCode: z.enum([
      'FEASIBLE_BEST',
      'FEASIBLE_NOT_BEST',
      'FAIL_THROUGHPUT',
      'FAIL_LATENCY',
      'FAIL_BUDGET',
      'BLOCKED_REQUIREMENT',
      'INVALID_GRAPH',
      'BOUND_CAPACITY',
      'BOUND_LATENCY',
      'BOUND_COST',
      'DUPLICATE_HASH',
      'UNPRICED',
      'OUTSIDE_SCOPE',
    ]),
    verdict: z.enum(['FEASIBLE', 'INFEASIBLE', 'UNAVAILABLE']).optional(),
    costMicroUsd: microUsd.optional(),
    evidence: z
      .strictObject({
        pointer: z.string().optional(),
        bound: z.string().optional(),
        ruleId: z.string().optional(),
      })
      .optional(),
  })
  .refine((event) => event.position !== undefined || event.reasonCode === 'OUTSIDE_SCOPE', {
    message: 'Only an agent proposal outside the scope has no position',
    path: ['position'],
  })
  .meta({ id: 'CandidateEvent' });
export type CandidateEvent = z.infer<typeof candidateEventSchema>;
/** What the pure enumerator yields: the server assigns `candidateId` when it stores the candidate. */
export type ComputedCandidate = Omit<CandidateEvent, 'candidateId'>;
export type SearchEvent =
  | { kind: 'candidate'; candidate: ComputedCandidate }
  | { kind: 'checkpoint'; continuation: ContinuationRecord };
/** Passed to `next()`: the enumerator reads no clock and no signal. */
export type EnumerateControl = { stop: 'deadline' | 'cancelled' };

const branchEvidenceSchema = z.strictObject({
  branchId: branchIdSchema,
  evidence: z.enum(['evaluated', 'bound', 'excluded', 'mixed']),
  ref: z.string(),
});

export const searchSummarySchema = z
  .strictObject({
    scopeId: idSchema('scp'),
    status: z.enum(['OPTIMAL', 'INFEASIBLE', 'INCOMPLETE']),
    counts: searchCountsSchema,
    winner: z
      .strictObject({ inputHash: hash, costMicroUsd: microUsd, position: searchPositionSchema })
      .optional(),
    limiting: z.array(failedCheckSchema).optional(),
    /** With INFEASIBLE: the cheapest design that meets every target but the budget, when that is settled. */
    withoutBudget: z
      .strictObject({ costMicroUsd: microUsd, position: searchPositionSchema })
      .optional(),
    stopReason: z.enum(['deadline', 'work_cap', 'cancelled', 'unpriced']).optional(),
    certificate: z
      .strictObject({
        scopeId: idSchema('scp'),
        covered: z.array(coveredRangeSchema),
        branches: z.array(branchEvidenceSchema),
      })
      .optional(),
    /** Present exactly when INCOMPLETE; after an `unpriced` stop it is a record only, never resumed. */
    continuation: continuationRecordSchema.optional(),
  })
  .refine((s) => (s.status === 'INCOMPLETE') === (s.continuation !== undefined), {
    message: 'A continuation is present exactly when the search is INCOMPLETE',
    path: ['continuation'],
  });
export type SearchSummary = z.infer<typeof searchSummarySchema>;

const searchRefs = { scopeId: idSchema('scp'), coverageId: idSchema('cov') };
export const searchResultSchema = z
  .discriminatedUnion('status', [
    z.strictObject({
      ...searchRefs,
      status: z.literal('OPTIMAL'),
      winnerRunId: idSchema('run'),
      certificateId: idSchema('crt'),
    }),
    z.strictObject({
      ...searchRefs,
      status: z.literal('INFEASIBLE'),
      certificateId: idSchema('crt'),
      limiting: z.array(failedCheckSchema),
    }),
    z.strictObject({
      ...searchRefs,
      status: z.literal('INCOMPLETE'),
      reason: z.string(),
      bestVerifiedRunId: idSchema('run').optional(),
    }),
  ])
  .meta({ id: 'SearchResult' });
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchScopeSchema = z
  .strictObject({
    scopeId: idSchema('scp'),
    /** Null for `from_numbers` and `from_proposal`. */
    basisId: basisIdSchema.nullable(),
    baselineRunId: idSchema('run'),
    requirementRev: z.number().int().min(1).nullable(),
    space: searchSpaceSchema,
    spaceDigest: hash,
    policyDigest: hash,
    versions: scenarioVersionsSchema,
    createdAt: z.iso.datetime(),
    /** The effective policy the search runs under; a continue job inherits it from here. */
    policy: policyContextSchema,
    proposalId: idSchema('prp').nullable(),
    buildSha: z.string(),
  })
  .meta({ id: 'SearchScope' });
export type SearchScope = z.infer<typeof searchScopeSchema>;

export const coverageRecordSchema = z
  .strictObject({
    coverageId: idSchema('cov'),
    scopeId: idSchema('scp'),
    jobId: idSchema('job'),
    slice: z.number().int().min(1),
    counts: searchCountsSchema,
    complete: z.boolean(),
    continuation: continuationRecordSchema.nullable(),
    incumbentRunId: idSchema('run').nullable(),
  })
  .meta({ id: 'CoverageRecord' });
export type CoverageRecord = z.infer<typeof coverageRecordSchema>;

export const certificateSchema = z
  .strictObject({
    certificateId: idSchema('crt'),
    scopeId: idSchema('scp'),
    status: z.enum(['OPTIMAL', 'INFEASIBLE']),
    slices: z.array(
      z.strictObject({
        slice: z.number().int().min(1),
        jobId: idSchema('job'),
        coverageId: idSchema('cov'),
      }),
    ),
    covered: z.array(coveredRangeSchema),
    branches: z.array(branchEvidenceSchema),
    winnerRunId: idSchema('run').optional(),
    limiting: z.array(failedCheckSchema).optional(),
  })
  .meta({ id: 'Certificate' });
export type Certificate = z.infer<typeof certificateSchema>;
