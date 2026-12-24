import type { FailedCheck } from '@systemcraft/domain';
import { type Assessed, numeric } from '../sizer/assess.js';
import type { Estimate, Limits } from '../bounds/bounds.js';

// The limiting figures of an INFEASIBLE space (A§10.8, A§9.7.1).

/** Distance to the targets: failures with no finite size first, then the summed relative violations. */
export interface Distance {
  hard: number;
  sum: number;
}

const violation = (actual: number, target: number): number =>
  target <= 0 ? Number.POSITIVE_INFINITY : Math.abs(actual - target) / target;

function total(violations: readonly number[]): Distance {
  let hard = 0;
  let sum = 0;
  for (const v of violations) {
    if (Number.isFinite(v)) sum += v;
    else hard += 1;
  }
  return { hard, sum };
}

export const distanceOf = (a: Assessed): Distance =>
  total(a.failed.map((c) => violation(numeric(c.actual), c.target)));

/** Never more than the true distance, because an estimate is what a size reaches at best. */
export function distanceAtBest(estimate: Estimate, limits: Limits): Distance {
  const headroom = limits.strict ? 0.7 : 0.95;
  return total([
    ...estimate.rho.flatMap((r) => (r.value > headroom ? [violation(r.value, headroom)] : [])),
    ...estimate.latency.flatMap((l) =>
      l.value > limits.maxLatencyMs ? [violation(l.value, limits.maxLatencyMs)] : [],
    ),
    ...(estimate.costMicroUsd !== null && estimate.costMicroUsd > limits.budgetMicroUsd
      ? [violation(estimate.costMicroUsd, limits.budgetMicroUsd)]
      : []),
  ]);
}

export const compareDistance = (a: Distance, b: Distance): number =>
  a.hard - b.hard || (a.sum < b.sum ? -1 : a.sum > b.sum ? 1 : 0);

const ORDER = { budget: 0, throughput: 1, latency: 2 } as const;

/** Failed checks, budget first, each kind by its largest violation. The budget names the largest charge. */
export function figuresOf(a: Assessed): FailedCheck[] {
  const byNode = a.result.cost.status === 'AVAILABLE' ? Object.entries(a.result.cost.byNode) : [];
  const [largest] = byNode.sort(([x, c], [y, d]) => d - c || (x < y ? -1 : 1));
  return a.failed
    .map((check, position) => ({ check, position }))
    .sort((x, y) => {
      const [v, w] = [x, y].map(({ check }) => violation(numeric(check.actual), check.target));
      return (
        ORDER[x.check.check] - ORDER[y.check.check] ||
        (v === w ? x.position - y.position : (w ?? 0) > (v ?? 0) ? 1 : -1)
      );
    })
    .map(({ check }) =>
      check.check === 'budget' && largest
        ? {
            ...check,
            limiting: { nodeId: largest[0], metric: 'costMicroUsd', threshold: check.target },
          }
        : check,
    );
}

/** With a price missing there is no closest option, only the nearest miss of each check. */
export function nearestMisses(tried: readonly Assessed[]): FailedCheck[] {
  const nearest = new Map<string, FailedCheck>();
  for (const a of tried)
    for (const check of figuresOf(a)) {
      const best = nearest.get(check.check);
      if (!best || numeric(check.actual) < numeric(best.actual)) nearest.set(check.check, check);
    }
  return [...nearest.values()].sort((x, y) => ORDER[x.check] - ORDER[y.check]);
}
