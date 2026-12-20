import { z } from 'zod';
import { canonicalJson } from '../canonical.js';
import { BasisId, NodeId, ProjectId, RunId, ScenarioSetId, Sha256Hex, VersionId } from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { MicroUsd, Revision, Timestamp } from './common.js';
import {
  ArchitectureDoc,
  Constraints,
  EngineInput,
  MoveId,
  ScalingSpec,
  ScenarioSpec,
  SURGE_MULTIPLIER_MAX,
  SurgeSpec,
  SwapSpec,
  Workload,
} from './graph.js';
import { Move, SizingChoice, SizingResult } from './optimizer.js';
import {
  BasisVersions,
  Ceiling,
  EngineResult,
  FailedCheck,
  Health,
  PriceIssue,
  Regime,
} from './results.js';

// CONTRACTS §3.4 scenarios and comparisons. The specs themselves (SurgeSpec, SwapTarget, ScenarioSpec, …) live in
// graph.ts because EngineInput carries one.

/** [A§9.7.1] */
export const FixSite = z.enum(['gateway', 'pool', 'primaryWrites', 'replicaReads']);
export type FixSite = z.infer<typeof FixSite>;

export const NextAction = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('try_move'),
    nodeId: NodeId,
    moveId: MoveId,
    effectPointer: JsonPointer,
  }),
  z.strictObject({ kind: z.literal('run_architect') }),
]);
export type NextAction = z.infer<typeof NextAction>;

const SurgeMultiplier = z.number().gt(1).lte(SURGE_MULTIPLIER_MAX);

/** Wire shape, exactly: no `kind`; `durationSec` (> 0) only with burst. 1× is an absent surge, never multiplier 1. */
export const SurgeRequest = z.discriminatedUnion('mode', [
  z.strictObject({ multiplier: SurgeMultiplier, mode: z.literal('sustained') }),
  z.strictObject({
    multiplier: SurgeMultiplier,
    mode: z.literal('burst'),
    durationSec: z.number().positive().optional(),
  }),
]);
export type SurgeRequest = z.infer<typeof SurgeRequest>;

/** Absent surge = 1×. */
export const BasisRequest = z.strictObject({
  versionId: VersionId,
  surge: SurgeRequest.optional(),
});
export type BasisRequest = z.infer<typeof BasisRequest>;

export type BasisView = {
  versionId: string;
  multiplier: number;
  mode: 'sustained' | 'burst';
  durationSec?: number;
};

/**
 * The only way the web app builds a BasisRequest, so two tabs at the same load send identical bases and a return to 1×
 * resolves the original basis ID. Range checks stay with the server (E_VALIDATION).
 */
export function toBasisRequest(view: BasisView): BasisRequest {
  const { versionId, multiplier } = view;
  if (multiplier === 1) {
    return { versionId };
  }
  if (view.mode === 'sustained') {
    return { versionId, surge: { multiplier, mode: 'sustained' } };
  }
  return view.durationSec === undefined
    ? { versionId, surge: { multiplier, mode: 'burst' } }
    : { versionId, surge: { multiplier, mode: 'burst', durationSec: view.durationSec } };
}

/** [GD] The immutable, content-addressed basis every scenario, scale, swap, comparison and Architect run forks from. */
export const ScenarioBasis = z
  .strictObject({
    /** 'bas_' + all 52 base32 characters of SHA-256(canonical JSON of the basis key), §3.4. */
    basisId: BasisId,
    versionId: VersionId,
    docHash: Sha256Hex,
    requirementRev: Revision.nullable(),
    surge: SurgeSpec.nullable(),
    /** { doc, scenario: surge | undefined } */
    input: EngineInput,
    /** Display only: the workload after the surge transformation. */
    effectiveWorkload: Workload,
    constraints: Constraints,
    versions: BasisVersions,
  })
  .refine((basis) => canonicalJson(basis.input.scenario ?? null) === canonicalJson(basis.surge), {
    message: 'input.scenario is the basis surge, and absent when surge is null',
    path: ['input', 'scenario'],
  });
export type ScenarioBasis = z.infer<typeof ScenarioBasis>;

export const OptionKind = z.enum([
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
export type OptionKind = z.infer<typeof OptionKind>;

/** Applied to the basis doc: empty for the baseline and stressed options; null only when blocked or saved_version. */
export const OptionPatch = z.strictObject({ moves: z.array(Move), sizing: z.array(SizingChoice) });
export type OptionPatch = z.infer<typeof OptionPatch>;

/** null exactly for blocked options and saved versions (their doc is the version's own, not a patch of the basis doc). */
function patchMatchesOption(option: {
  kind: OptionKind;
  patch: OptionPatch | null;
  blocked?: unknown;
}): boolean {
  return (
    (option.patch === null) === (option.blocked !== undefined || option.kind === 'saved_version')
  );
}

const PATCH_RULE = {
  message: 'patch is null exactly for blocked and saved_version options',
  path: ['patch'],
};

export const SizingOutcome = z.strictObject({
  status: SizingResult.shape.status,
  coverage: SizingResult.shape.coverage,
  failed: z.array(FailedCheck),
});
export type SizingOutcome = z.infer<typeof SizingOutcome>;

/** A blocked option (A§9.3) has no input, patch or run; it keeps what was attempted and why it was refused. */
export const BlockedOption = z.strictObject({
  ruleId: z.string().min(1),
  message: z.string(),
  factIds: z.array(z.string().min(1)),
  attempted: ScenarioSpec,
  /** The policy revision that blocked it. */
  requirementRev: Revision.nullable(),
  /** Set by compare when the target basis pins another revision. */
  stale: z.boolean().optional(),
});
export type BlockedOption = z.infer<typeof BlockedOption>;

export const OptionRef = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('version'), versionId: VersionId }),
  z.strictObject({
    kind: z.literal('scenario_option'),
    scenarioSetId: ScenarioSetId,
    optionId: z.string().min(1),
  }),
]);
export type OptionRef = z.infer<typeof OptionRef>;

const optionInputShape = {
  optionKey: z.string().min(1),
  kind: OptionKind,
  label: z.string().min(1),
  ref: OptionRef,
};

/** compare() input: a doc to evaluate, or a blocked option that is never evaluated, ranked or recommended. */
export const OptionInput = z.union([
  z.strictObject({ ...optionInputShape, doc: ArchitectureDoc }),
  z.strictObject({ ...optionInputShape, doc: z.null(), blocked: BlockedOption }),
]);
export type OptionInput = z.infer<typeof OptionInput>;

export const DeltaMetric = z.enum([
  'monthlyCost',
  'systemMaxRps',
  'nodeMaxRps',
  'e2eMs',
  'rho',
  'utilisation',
]);
export type DeltaMetric = z.infer<typeof DeltaMetric>;

const deltaShape = {
  deltaId: z.string().min(1),
  metric: DeltaMetric,
  unit: z.enum(['microUSD', 'rps', 'ms', 'ratio']),
  fromOptionId: z.string().min(1),
  toOptionId: z.string().min(1),
  /** null when an operand is unavailable or a denominator is zero. */
  value: z.number().nullable(),
  formula: z.string().min(1),
};

/** Operands name both runs, so a saving links to both values. */
export const Delta = z.strictObject({
  ...deltaShape,
  operands: z.array(z.strictObject({ runId: RunId, pointer: JsonPointer })),
});
export type Delta = z.infer<typeof Delta>;

export const ComputedDelta = z.strictObject({
  ...deltaShape,
  operands: z.array(z.strictObject({ optionKey: z.string().min(1), pointer: JsonPointer })),
});
export type ComputedDelta = z.infer<typeof ComputedDelta>;

const OptionIdRef = z.strictObject({ optionId: z.string().min(1) });

const comparisonShape = {
  basis: z.strictObject({
    basisId: BasisId,
    regimes: z.array(Regime),
    snapshotId: z.string().min(1),
    constraints: Constraints,
    workloadHash: Sha256Hex,
  }),
  outcome: z.enum(['recommended', 'no_fit', 'withheld', 'all_blocked']),
  eligibility: z.array(
    z.strictObject({
      optionId: z.string().min(1),
      eligible: z.boolean(),
      failedPredicates: z.array(z.string()),
    }),
  ),
  /** null when withheld or all blocked. */
  ranking: z
    .array(z.strictObject({ optionId: z.string().min(1), rank: z.number().int().positive() }))
    .nullable(),
  /** Exactly one eligible FEASIBLE option, or null. */
  recommendation: OptionIdRef.nullable(),
  /** Only when some option is eligible; never a fictitious closest option. */
  noFit: z
    .strictObject({
      closestOptionId: z.string().min(1),
      action: NextAction,
      trials: z.array(
        z.strictObject({
          moveId: MoveId,
          status: z.enum(['skipped', 'evaluated']),
          reason: z.string().optional(),
          effectPointer: JsonPointer.optional(),
        }),
      ),
    })
    .nullable(),
  withheld: z
    .strictObject({ reason: z.literal('UNPRICED'), priceIssues: z.array(PriceIssue) })
    .nullable(),
  sensitivity: z
    .union([
      z.strictObject({
        kind: z.literal('break_even'),
        rps: z.number(),
        between: z.tuple([z.string(), z.string()]),
      }),
      z.strictObject({ kind: z.literal('none'), reason: z.string() }),
    ])
    .nullable(),
};

type ComparisonCore = {
  outcome: 'recommended' | 'no_fit' | 'withheld' | 'all_blocked';
  ranking: unknown[] | null;
  recommendation: unknown;
  noFit: unknown;
  withheld: unknown;
};

function comparisonOutcomeIssues(comparison: ComparisonCore, ctx: z.RefinementCtx): void {
  const { outcome } = comparison;
  if ((outcome === 'recommended') !== (comparison.recommendation !== null)) {
    ctx.addIssue({
      code: 'custom',
      message: 'recommendation is set exactly when outcome is recommended',
      path: ['recommendation'],
    });
  }
  if ((outcome === 'withheld') !== (comparison.withheld !== null)) {
    ctx.addIssue({
      code: 'custom',
      message: 'withheld is set exactly when outcome is withheld',
      path: ['withheld'],
    });
  }
  if (comparison.noFit !== null && outcome !== 'no_fit') {
    ctx.addIssue({
      code: 'custom',
      message: 'noFit is set only when outcome is no_fit',
      path: ['noFit'],
    });
  }
  if ((outcome === 'withheld' || outcome === 'all_blocked') && comparison.ranking !== null) {
    ctx.addIssue({
      code: 'custom',
      message: 'ranking is null when withheld or all blocked',
      path: ['ranking'],
    });
  }
}

export const Comparison = z
  .strictObject({ ...comparisonShape, deltas: z.array(Delta) })
  .superRefine(comparisonOutcomeIssues);
export type Comparison = z.infer<typeof Comparison>;

export const ScenarioKind = z.enum(['surge', 'scaling', 'swap', 'compare']);
export type ScenarioKind = z.infer<typeof ScenarioKind>;

const Rho = z.union([z.number(), z.literal('unbounded')]);

export const SurgeDetails = z.strictObject({
  newBottlenecks: z.array(
    z.strictObject({
      nodeId: NodeId,
      from: Health,
      to: Health,
      rhoFrom: Rho,
      rhoTo: Rho,
      dimension: z.string().min(1),
    }),
  ),
  survival: z.strictObject({
    status: z.enum(['found', 'best_found', 'not_found', 'unavailable']),
    absoluteMicroUsd: MicroUsd.nullable(),
    monthlyDeltaMicroUsd: MicroUsd.nullable(),
    windowOnlyMicroUsd: MicroUsd.nullable(),
    limitingFigure: z.string().optional(),
  }),
});
export type SurgeDetails = z.infer<typeof SurgeDetails>;

type ReferencedComparison = {
  eligibility: { optionId: string }[];
  ranking: { optionId: string }[] | null;
  recommendation: { optionId: string } | null;
  noFit: { closestOptionId: string } | null;
  deltas: { fromOptionId: string; toOptionId: string }[];
};

/** Every option a comparison names exists, and a blocked option is never ranked, recommended or picked as closest. */
function optionReferenceIssues(
  options: readonly { id: string; blocked: boolean }[],
  comparison: ReferencedComparison,
  ctx: z.RefinementCtx,
): void {
  const blocked = new Map(options.map((option) => [option.id, option.blocked]));
  const check = (optionId: string, path: (string | number)[], allowBlocked: boolean): void => {
    const isBlocked = blocked.get(optionId);
    if (isBlocked === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Unknown option '${optionId}'`,
        path: ['comparison', ...path],
      });
    } else if (isBlocked && !allowBlocked) {
      ctx.addIssue({
        code: 'custom',
        message: `Blocked option '${optionId}' is never ranked, recommended or picked as closest`,
        path: ['comparison', ...path],
      });
    }
  };
  comparison.eligibility.forEach((entry, index) =>
    check(entry.optionId, ['eligibility', index, 'optionId'], true),
  );
  comparison.ranking?.forEach((entry, index) =>
    check(entry.optionId, ['ranking', index, 'optionId'], false),
  );
  if (comparison.recommendation !== null) {
    check(comparison.recommendation.optionId, ['recommendation', 'optionId'], false);
  }
  if (comparison.noFit !== null) {
    check(comparison.noFit.closestOptionId, ['noFit', 'closestOptionId'], false);
  }
  comparison.deltas.forEach((delta, index) => {
    check(delta.fromOptionId, ['deltas', index, 'fromOptionId'], false);
    check(delta.toOptionId, ['deltas', index, 'toOptionId'], false);
  });
}

export const ComputedOption = z
  .strictObject({
    /** 'A', 'B', … stable within the computation. */
    optionKey: z.string().min(1),
    kind: OptionKind,
    label: z.string().min(1),
    spec: ScenarioSpec.optional(),
    versionId: VersionId.optional(),
    /** null when blocked before any input exists, and for saved versions. */
    patch: OptionPatch.nullable(),
    input: EngineInput.nullable(),
    inputHash: Sha256Hex.nullable(),
    /** The server stores it as a canonical run and binds runId. */
    result: EngineResult.nullable(),
    blocked: BlockedOption.optional(),
    sizing: SizingOutcome.optional(),
    notes: z.array(z.string()),
  })
  .refine(patchMatchesOption, PATCH_RULE);
export type ComputedOption = z.infer<typeof ComputedOption>;

/** Pure output of surge/scaling/swap/compare: no server IDs, no run IDs, no clock. */
export const ScenarioComputation = z
  .strictObject({
    kind: ScenarioKind,
    basisHash: Sha256Hex,
    options: z.array(ComputedOption),
    comparison: z
      .strictObject({ ...comparisonShape, deltas: z.array(ComputedDelta) })
      .superRefine(comparisonOutcomeIssues),
    surge: SurgeDetails.optional(),
  })
  .superRefine((computation, ctx) => {
    optionReferenceIssues(
      computation.options.map((option) => ({
        id: option.optionKey,
        blocked: option.blocked !== undefined,
      })),
      computation.comparison,
      ctx,
    );
  });
export type ScenarioComputation = z.infer<typeof ScenarioComputation>;

/** Server record (scenario_sets row); a reload never recalculates. */
export const ScenarioOption = z
  .strictObject({
    /** = optionKey */
    optionId: z.string().min(1),
    kind: OptionKind,
    label: z.string().min(1),
    spec: ScenarioSpec.optional(),
    /** For saved versions. */
    versionId: VersionId.optional(),
    /** null exactly for blocked and saved_version options. */
    patch: OptionPatch.nullable(),
    /** null when the option is blocked or invalid. */
    runId: RunId.nullable(),
    inputHash: Sha256Hex.nullable(),
    resultHash: Sha256Hex.nullable(),
    verdict: z.enum(['FEASIBLE', 'INFEASIBLE', 'UNAVAILABLE']).nullable(),
    /** null when cost is UNAVAILABLE. */
    totalMicroUsd: MicroUsd.nullable(),
    systemMaxRps: Ceiling.nullable(),
    e2eMs: z.union([z.number(), z.literal('unstable')]).nullable(),
    blocked: BlockedOption.optional(),
    /** For sized options (§9.8). */
    sizing: SizingOutcome.optional(),
    /** Deterministic notes, e.g. 'cannot fix: writes bound to the primary'. */
    notes: z.array(z.string()),
  })
  .refine(patchMatchesOption, PATCH_RULE);
export type ScenarioOption = z.infer<typeof ScenarioOption>;

export const ScenarioSetSpec = z.union([
  SurgeSpec,
  ScalingSpec,
  SwapSpec,
  z.strictObject({ optionRefs: z.array(OptionRef) }),
]);
export type ScenarioSetSpec = z.infer<typeof ScenarioSetSpec>;

const ScenarioSetFields = z.strictObject({
  scenarioSetId: ScenarioSetId,
  projectId: ProjectId,
  versionId: VersionId,
  basis: ScenarioBasis,
  kind: ScenarioKind,
  spec: ScenarioSetSpec,
  options: z.array(ScenarioOption),
  comparison: Comparison,
  surge: SurgeDetails.optional(),
  createdAt: Timestamp,
});

function scenarioSetIssues(
  set: Pick<z.infer<typeof ScenarioSetFields>, 'kind' | 'spec' | 'options' | 'comparison'>,
  ctx: z.RefinementCtx,
): void {
  const specKind = 'kind' in set.spec ? set.spec.kind : 'compare';
  if (specKind !== set.kind) {
    ctx.addIssue({
      code: 'custom',
      message: `spec does not match kind '${set.kind}'`,
      path: ['spec'],
    });
  }
  optionReferenceIssues(
    set.options.map((option) => ({ id: option.optionId, blocked: option.blocked !== undefined })),
    set.comparison,
    ctx,
  );
  const recommended = set.comparison.recommendation?.optionId;
  if (recommended !== undefined) {
    const option = set.options.find((candidate) => candidate.optionId === recommended);
    const eligible = set.comparison.eligibility.find(
      (entry) => entry.optionId === recommended,
    )?.eligible;
    if (option !== undefined && (option.verdict !== 'FEASIBLE' || eligible !== true)) {
      ctx.addIssue({
        code: 'custom',
        message: 'The recommended option must be eligible and FEASIBLE',
        path: ['comparison', 'recommendation', 'optionId'],
      });
    }
  }
}

export const ScenarioSet = ScenarioSetFields.superRefine(scenarioSetIssues);
export type ScenarioSet = z.infer<typeof ScenarioSet>;

/** §3.8 ReplayEvidence: a scenario set without its project binding, re-stored with new IDs on replay. */
export const ScenarioSetEvidence = ScenarioSetFields.omit({
  projectId: true,
  versionId: true,
  createdAt: true,
}).superRefine(scenarioSetIssues);
export type ScenarioSetEvidence = z.infer<typeof ScenarioSetEvidence>;
