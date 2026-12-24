import type {
  Bundles,
  ComputedDelta,
  ComputedOption,
  PolicyContext,
  PriceIssue,
  Regime,
  ScenarioBasis,
  ScenarioComputation,
  ValidResult,
} from '@systemcraft/domain';
import { eligibility } from '@systemcraft/knowledge';
import { workloadHash } from './basis.js';
import { finite, slowest, thresholdOf } from './facts.js';
import { nextStep } from './nofit.js';
import { totalOf, validResult } from './option.js';

// The deterministic comparison (A§9.7): filter by requirements, then rank or explain why nothing fits.

type Comparison = ScenarioComputation['comparison'];
type Eligibility = Comparison['eligibility'][number];

const order = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function eligibilityOf(
  option: ComputedOption,
  policy: PolicyContext,
  bundles: Bundles,
): Eligibility {
  const optionId = option.optionKey;
  if (option.blocked)
    return { optionId, eligible: false, failedPredicates: [option.blocked.ruleId] };
  const result = validResult(option);
  if (!option.input || !result)
    return { optionId, eligible: false, failedPredicates: ['valid_design'] };
  const found = eligibility(option.input.doc, result, policy, bundles);
  const failed = [...found.gaps, ...found.violations].map((f) => f.outcome.predicateId);
  return {
    optionId,
    eligible: found.eligible,
    failedPredicates: [...new Set(failed)].sort(byText),
  };
}

/** Smallest latency margin and smallest headroom over all regimes. */
function margins(result: ValidResult): { latency: number; headroom: number } {
  const { maxLatencyMs, feasibilityMode } = result.inputs.constraints;
  let rho = 0;
  for (const regime of Object.values(result.regimes))
    for (const node of Object.values(regime.nodes))
      if (node.rho !== 'not_applicable') rho = Math.max(rho, finite(node.rho));
  return {
    latency: maxLatencyMs - finite(slowest(result).value),
    headroom: thresholdOf(feasibilityMode) - rho,
  };
}

/** A§9.7 step 5. The option key makes it total, so the options' own order never matters. */
export function rankFeasible(
  options: readonly ComputedOption[],
  effort: (option: ComputedOption) => number = () => 0,
): ComputedOption[] {
  return options
    .map((option) => {
      const result = validResult(option);
      return {
        option,
        cost: totalOf(result) ?? Number.POSITIVE_INFINITY,
        effort: effort(option),
        ...(result ? margins(result) : { latency: 0, headroom: 0 }),
      };
    })
    .sort(
      (a, b) =>
        order(a.cost, b.cost) ||
        order(b.latency, a.latency) ||
        order(b.headroom, a.headroom) ||
        order(a.effort, b.effort) ||
        byText(a.option.optionKey, b.option.optionKey),
    )
    .map((k) => k.option);
}

/** A§9.7.1: unstable, unbounded and zero-target failures first, then the sum of relative violations. */
export function distance(result: ValidResult): { hard: number; sum: number } {
  let hard = 0;
  let sum = 0;
  for (const check of result.verdict.checks) {
    if (check.status !== 'FAIL') continue;
    if (typeof check.actual !== 'number' || check.target <= 0) hard += 1;
    else sum += Math.abs(check.actual - check.target) / check.target;
  }
  return { hard, sum };
}

export const closestFailed = (options: readonly ComputedOption[]): ComputedOption | undefined =>
  options
    .flatMap((option) => {
      const result = validResult(option);
      return result ? [{ option, ...distance(result) }] : [];
    })
    .sort(
      (a, b) =>
        order(a.hard, b.hard) ||
        order(a.sum, b.sum) ||
        byText(a.option.optionKey, b.option.optionKey),
    )[0]?.option;

interface Reading {
  metric: ComputedDelta['metric'];
  unit: ComputedDelta['unit'];
  read: (r: ValidResult) => { value: number | string | null | undefined; pointer: string };
}

const READINGS: readonly Reading[] = [
  {
    metric: 'monthlyCost',
    unit: 'microUSD',
    read: (r) => ({ value: totalOf(r), pointer: '/cost/totalMicroUsd' }),
  },
  {
    metric: 'systemMaxRps',
    unit: 'rps',
    read: (r) => ({ value: r.ceilings.systemMaxRps, pointer: '/ceilings/systemMaxRps' }),
  },
  { metric: 'e2eMs', unit: 'ms', read: slowest },
];

const nodeReading = (nodeId: string): Reading => ({
  metric: 'nodeMaxRps',
  unit: 'rps',
  read: (r) => ({
    value: r.regimes.baseline.nodes[nodeId]?.ceilingEntryRps,
    pointer: `/regimes/baseline/nodes/${nodeId}/ceilingEntryRps`,
  }),
});

/** `to − from` for cost, throughput and latency, and for one node's ceiling when a node was changed. */
export function deltasBetween(
  from: ComputedOption,
  to: ComputedOption,
  nodeId?: string,
): ComputedDelta[] {
  const a = validResult(from);
  const b = validResult(to);
  if (!a || !b) return [];
  const readings = nodeId === undefined ? READINGS : [...READINGS, nodeReading(nodeId)];
  return readings.map(({ metric, unit, read }) => {
    const x = read(a);
    const y = read(b);
    return {
      deltaId: `${from.optionKey}-${to.optionKey}-${metric}`,
      metric,
      unit,
      fromOptionId: from.optionKey,
      toOptionId: to.optionKey,
      value: typeof x.value === 'number' && typeof y.value === 'number' ? y.value - x.value : null,
      formula: `${to.optionKey} − ${from.optionKey}`,
      operands: [
        { optionKey: from.optionKey, pointer: x.pointer },
        { optionKey: to.optionKey, pointer: y.pointer },
      ],
    };
  });
}

export interface ComparisonFacts {
  /** The common load every compared option ran at. */
  basis: ScenarioBasis;
  options: readonly ComputedOption[];
  /** Options shown beside the ranked ones but run at another load. */
  reference?: readonly ComputedOption[];
  deltas: ComputedDelta[];
  policy: PolicyContext;
  bundles: Bundles;
  effort?: (option: ComputedOption) => number;
}

export interface Compared {
  /** Every option in display order, then the no-fit trial that helped, which is never ranked. */
  options: ComputedOption[];
  comparison: Comparison;
}

export function compareOptions(facts: ComparisonFacts): Compared {
  const shown = [...(facts.reference ?? []), ...facts.options];
  const comparison = verdictOf(facts);
  if (comparison.outcome !== 'no_fit') return { options: shown, comparison };
  const closest = shown.find((o) => o.optionKey === comparison.noFit?.closestOptionId);
  if (!closest) return { options: shown, comparison };
  // The trial's own deltas are appended, so an effect points at the figures of both runs.
  const effects = READINGS.map((r) => r.metric);
  const { noFit, option } = nextStep(
    closest,
    facts.policy,
    facts.bundles,
    (metric) => `/comparison/deltas/${facts.deltas.length + effects.indexOf(metric)}`,
  );
  return {
    options: option ? [...shown, option] : shown,
    comparison: {
      ...comparison,
      noFit,
      deltas: option ? [...facts.deltas, ...deltasBetween(closest, option)] : facts.deltas,
    },
  };
}

function verdictOf(facts: ComparisonFacts): Comparison {
  const { basis, options, policy, bundles } = facts;
  const checked = options.map((option) => eligibilityOf(option, policy, bundles));
  const eligible = options.filter((_, i) => checked[i]?.eligible);
  const regimes = new Set<string>();
  for (const option of options)
    for (const regime of Object.keys(validResult(option)?.regimes ?? {})) regimes.add(regime);

  const base: Comparison = {
    basis: {
      basisId: basis.basisId,
      regimes: [...regimes].sort(byText) as Regime[],
      snapshotId: bundles.pricing.snapshotId,
      constraints: basis.constraints,
      workloadHash: workloadHash(basis),
    },
    outcome: 'all_blocked',
    deltas: facts.deltas,
    eligibility: checked,
    ranking: null,
    recommendation: null,
    noFit: null,
    withheld: null,
    sensitivity: null,
  };
  if (eligible.length === 0) return base;

  const priceIssues: PriceIssue[] = eligible.flatMap((option) => {
    const cost = validResult(option)?.cost;
    return cost?.status === 'UNAVAILABLE' ? [cost.reason] : [];
  });
  if (priceIssues.length > 0)
    return { ...base, outcome: 'withheld', withheld: { reason: 'UNPRICED', priceIssues } };

  const ranked = rankFeasible(
    eligible.filter((option) => validResult(option)?.verdict.overall === 'FEASIBLE'),
    facts.effort,
  );
  const [first] = ranked;
  if (first)
    return {
      ...base,
      outcome: 'recommended',
      ranking: ranked.map((option, i) => ({ optionId: option.optionKey, rank: i + 1 })),
      recommendation: { optionId: first.optionKey },
      sensitivity: { kind: 'none', reason: 'No verified break-even' },
    };
  const closest = closestFailed(eligible);
  return closest
    ? {
        ...base,
        outcome: 'no_fit',
        noFit: {
          closestOptionId: closest.optionKey,
          action: { kind: 'run_architect' },
          trials: [],
        },
      }
    : base;
}
