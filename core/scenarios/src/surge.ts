import type {
  Bundles,
  ComputedOption,
  PolicyContext,
  ScenarioBasis,
  ScenarioComputation,
  SizingResult,
  SurgeOutcome,
  SurgeSpec,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { sizeAll, sizingDiff } from '@systemcraft/optimizer';
import { atSurge } from './basis.js';
import { compareOptions, deltasBetween, type NoFit } from './comparison.js';
import { finite, worse, writeBoundNotes } from './facts.js';
import { evaluateOption, overBudget, totalOf, validResult } from './option.js';

// Traffic surge (A§9.1): the saved design at 1×, the same design at k×, and the cheapest size that survives k×.

type Bottleneck = SurgeOutcome['newBottlenecks'][number];

function newBottlenecks(before: ValidResult, after: ValidResult): Bottleneck[] {
  const highest = before.regimes['peak'] ?? before.regimes.baseline;
  const worst = new Map<string, Bottleneck>();
  for (const [regime, now] of Object.entries(after.regimes)) {
    // A burst has no 1× regime of its own, so it compares with the highest one.
    const was = Object.entries(before.regimes).find(([name]) => name === regime)?.[1] ?? highest;
    for (const [nodeId, node] of Object.entries(now.nodes)) {
      const old = was.nodes[nodeId];
      if (!old || old.rho === 'not_applicable' || node.rho === 'not_applicable') continue;
      if (!worse(node.health, old.health)) continue;
      const known = worst.get(nodeId);
      if (known && finite(known.rhoTo) >= finite(node.rho)) continue;
      worst.set(nodeId, {
        nodeId,
        from: old.health,
        to: node.health,
        rhoFrom: old.rho,
        rhoTo: node.rho,
        dimension: node.binding ?? 'utilisation',
      });
    }
  }
  return [...worst.values()].sort((a, b) => {
    const x = finite(a.rhoTo);
    const y = finite(b.rhoTo);
    return x === y ? (a.nodeId < b.nodeId ? -1 : 1) : y > x ? 1 : -1;
  });
}

const figure = (check: NonNullable<SizingResult['limiting']>[number]): string => {
  const actual = typeof check.actual === 'number' ? check.actual.toFixed(2) : check.actual;
  const where = check.limiting
    ? `${check.limiting.nodeId} (${check.limiting.metric})`
    : 'The design';
  const regime = check.regime ? ` at ${check.regime}` : '';
  return `${where} reaches ${actual} against ${check.target}${regime}`;
};

const SURVIVAL: Record<SizingResult['status'], SurgeOutcome['survival']['status']> = {
  OPTIMAL: 'found',
  FEASIBLE_CANDIDATE: 'best_found',
  NO_SOLUTION: 'not_found',
  INCOMPLETE: 'not_found',
  UNPRICED: 'unavailable',
};

const runArchitect = (closest: ComputedOption): NoFit => ({
  closestOptionId: closest.optionKey,
  action: { kind: 'run_architect' },
  trials: [],
});

function survivalOption(
  basis: ScenarioBasis,
  stressed: ScenarioBasis,
  spec: SurgeSpec,
  before: ValidResult | null,
  bundles: Bundles,
  policy: PolicyContext,
): { option: ComputedOption; survival: SurgeOutcome['survival'] } {
  const sizing = sizeAll(
    stressed.input,
    {
      regimes: [],
      feasibilityMode: basis.constraints.feasibilityMode,
      enforceBudget: false,
      locks: policy.locks,
    },
    bundles,
    policy,
  );
  const { doc } = sizing.asBuilt.input;
  const option = evaluateOption(
    {
      optionKey: 'C',
      kind: 'survival',
      label: `${spec.multiplier}× resized`,
      input: sizing.asBuilt.input,
      patch: { moves: [], sizing: sizingDiff(basis.input.doc, doc, bundles) },
      spec,
      sizing,
    },
    bundles,
  );
  const result = validResult(option);
  const limits = (sizing.limiting ?? []).map(figure);
  option.notes = [
    ...limits.map((limit) => `${limit}: no size fixes this. Swap it or run the Architect`),
    ...(overBudget(result) ? ['budget still exceeded'] : []),
  ];

  const status = SURVIVAL[sizing.status];
  const total = status === 'found' || status === 'best_found' ? totalOf(result) : null;
  const original = totalOf(before);
  // The burst's own usage: the resized design with and without it. Fixed upgrades stay in the monthly figure.
  let windowOnly = total === null ? null : 0;
  if (total !== null && spec.mode === 'burst') {
    const quiet = evaluate({ doc }, bundles);
    const without = quiet.valid ? totalOf(quiet) : null;
    windowOnly = without === null ? null : total - without;
  }
  return {
    option,
    survival: {
      status,
      absoluteMicroUsd: total,
      monthlyDeltaMicroUsd: total === null || original === null ? null : total - original,
      windowOnlyMicroUsd: windowOnly,
      ...(limits[0] === undefined ? {} : { limitingFigure: limits[0] }),
    },
  };
}

export function surge(
  basis: ScenarioBasis,
  spec: SurgeSpec,
  bundles: Bundles,
  policy: PolicyContext,
): ScenarioComputation {
  const stressed = atSurge(basis, spec, bundles);
  const calm = stressed.surge === null;
  const original = evaluateOption(
    {
      optionKey: 'A',
      kind: 'baseline',
      label: '1× as built',
      input: { doc: basis.input.doc },
      patch: null,
    },
    bundles,
  );
  const before = validResult(original);
  const options = [original];

  let bottlenecks: Bottleneck[] = [];
  if (!calm) {
    const option = evaluateOption(
      {
        optionKey: 'B',
        kind: 'stressed',
        label: `${spec.multiplier}× unchanged`,
        input: stressed.input,
        patch: null,
        spec,
      },
      bundles,
    );
    const after = validResult(option);
    if (before && after) bottlenecks = newBottlenecks(before, after);
    if (after) option.notes = writeBoundNotes(basis.input.doc, after, bundles);
    options.push(option);
  }

  const unchanged = totalOf(before);
  let survival: SurgeOutcome['survival'] = {
    status: unchanged === null ? 'unavailable' : 'found',
    absoluteMicroUsd: unchanged,
    monthlyDeltaMicroUsd: unchanged === null ? null : 0,
    windowOnlyMicroUsd: unchanged === null ? null : 0,
  };
  const failing = before?.verdict.checks.some((c) => c.check !== 'budget' && c.status === 'FAIL');
  if (before && (!calm || failing)) {
    const sized = survivalOption(basis, stressed, spec, before, bundles, policy);
    options.push(sized.option);
    survival = sized.survival;
  }

  return {
    kind: 'surge',
    basisHash: original.inputHash ?? '',
    options,
    // The 1× design is shown but not ranked: different loads never compete (A§9.7 step 2).
    comparison: compareOptions({
      basis: stressed,
      options: calm ? options : options.filter((o) => o.kind !== 'baseline'),
      deltas: options.slice(1).flatMap((option) => deltasBetween(original, option)),
      policy,
      bundles,
      noFitFor: runArchitect,
    }),
    surge: { newBottlenecks: bottlenecks, survival },
  };
}
