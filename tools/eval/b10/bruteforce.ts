import type {
  ArchitectureDoc,
  MeasuredCheck,
  SizingValues,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { bundlesFor, design, type SearchCase, sizingOf, withSizes } from './designs.js';

// Tries every topology and size with the engine: no bounds, no early exit and nothing imported from the optimizer.
// Ranking follows ARCHITECTURE §9.7 step 5, the closest failure §9.7.1, and the search status §10.8.

export interface Figure {
  check: MeasuredCheck['check'];
  nodeId: string | null;
  actual: number | string;
  target: number;
  unit: string;
}
export interface OracleResult {
  status: 'OPTIMAL' | 'INFEASIBLE' | 'INCOMPLETE';
  minimumMicroUsd: number | null;
  winner: { branchId: string; index: number; sizing: ({ nodeId: string } & SizingValues)[] } | null;
  feasibleCount: number;
  unresolvedCount: number;
  branches: { branchId: string; positions: number; feasible: number }[];
  limiting: Figure[];
}

interface Tried {
  branchId: string;
  index: number;
  sizing: ({ nodeId: string } & SizingValues)[];
  result: ValidResult;
}

const CHECKS = ['budget', 'throughput', 'latency'] as const;
const finite = (v: number | string): number =>
  typeof v === 'number' ? v : Number.POSITIVE_INFINITY;
const compare = (a: number | string, b: number | string): number => (a < b ? -1 : a > b ? 1 : 0);
const byPosition = (a: Tried, b: Tried): number =>
  compare(a.branchId, b.branchId) || compare(a.index, b.index);

const measured = (t: Tried): MeasuredCheck[] =>
  t.result.verdict.checks.flatMap((c) => (c.status === 'UNAVAILABLE' ? [] : [c as MeasuredCheck]));
const failed = (t: Tried): MeasuredCheck[] => measured(t).filter((c) => c.status === 'FAIL');
const worst = (t: Tried, check: MeasuredCheck['check']): number =>
  Math.max(0, ...measured(t).flatMap((c) => (c.check === check ? [finite(c.actual)] : [])));
const violation = (c: MeasuredCheck): number =>
  c.target <= 0 ? Number.POSITIVE_INFINITY : Math.abs(finite(c.actual) - c.target) / c.target;

function closeness(t: Tried): [number, number] {
  let hard = 0;
  let sum = 0;
  for (const v of failed(t).map(violation)) {
    if (v === Number.POSITIVE_INFINITY) hard += 1;
    else sum += v;
  }
  return [hard, sum];
}

function figure(t: Tried, c: MeasuredCheck): Figure {
  let nodeId = c.limiting?.nodeId ?? null;
  if (c.check === 'budget' && t.result.cost.status === 'AVAILABLE') {
    const [largest] = Object.entries(t.result.cost.byNode).sort(
      ([a, x], [b, y]) => compare(y, x) || compare(a, b),
    );
    nodeId = largest?.[0] ?? null;
  }
  return { check: c.check, nodeId, actual: c.actual, target: c.target, unit: c.unit };
}

/** The failed checks of one design, budget first, then throughput and latency, largest violation first. */
const figures = (t: Tried): Figure[] =>
  CHECKS.flatMap((check) =>
    failed(t)
      .filter((c) => c.check === check)
      .sort((a, b) => compare(violation(b), violation(a)))
      .map((c) => figure(t, c)),
  );

function limitingOf(tried: readonly Tried[]): Figure[] {
  const priced = tried.every((t) => t.result.cost.status === 'AVAILABLE');
  if (priced) {
    const [closest] = [...tried].sort((a, b) => {
      const [x, y] = [closeness(a), closeness(b)];
      return compare(x[0], y[0]) || compare(x[1], y[1]) || byPosition(a, b);
    });
    return closest ? figures(closest) : [];
  }
  // §10.8: no closest option when a price is missing, so give the nearest miss of each check.
  return CHECKS.flatMap((check) => {
    const [nearest] = tried
      .flatMap((t) => figures(t).filter((f) => f.check === check))
      .sort((a, b) => compare(finite(a.actual), finite(b.actual)));
    return nearest ? [nearest] : [];
  });
}

function sizeAt(c: SearchCase, index: number): ({ nodeId: string } & SizingValues)[] {
  const picked: ({ nodeId: string } & SizingValues)[] = [];
  let rest = index;
  for (const { nodeId, choices } of [...sizingOf(c)].reverse()) {
    picked.unshift({ nodeId, ...choices[rest % choices.length]! });
    rest = Math.floor(rest / choices.length);
  }
  return picked;
}

export function bruteForce(c: SearchCase): OracleResult {
  const bundles = bundlesFor(c);
  const positions = sizingOf(c).reduce((n, s) => n * s.choices.length, 1);
  const tried: Tried[] = [];
  const branches: OracleResult['branches'] = [];
  for (let mask = 0; mask < 2 ** c.switches.length; mask += 1) {
    const bits = mask.toString(2).padStart(c.switches.length, '0');
    const branchId = c.switches.length === 0 ? 'b' : `b${bits}`;
    const on = c.switches.filter((_, i) => bits[i] === '1');
    const doc: ArchitectureDoc = design(c, on);
    let feasible = 0;
    for (let index = 0; index < positions; index += 1) {
      const sizing = sizeAt(c, index);
      const result = evaluate({ doc: withSizes(doc, sizing) }, bundles);
      if (!result.valid) throw new Error(`${c.id} ${branchId}: ${JSON.stringify(result.issues)}`);
      if (result.verdict.overall === 'FEASIBLE') feasible += 1;
      tried.push({ branchId, index, sizing, result });
    }
    branches.push({ branchId, positions, feasible });
  }

  const cost = (t: Tried): number =>
    t.result.cost.status === 'AVAILABLE' ? t.result.cost.totalMicroUsd : Number.POSITIVE_INFINITY;
  const [best] = tried
    .filter((t) => t.result.verdict.overall === 'FEASIBLE')
    .sort(
      (a, b) =>
        compare(cost(a), cost(b)) ||
        compare(worst(a, 'latency'), worst(b, 'latency')) ||
        compare(worst(a, 'throughput'), worst(b, 'throughput')) ||
        byPosition(a, b),
    );
  const unresolved = tried.filter((t) => t.result.verdict.overall === 'UNAVAILABLE').length;
  const status = unresolved > 0 ? 'INCOMPLETE' : best ? 'OPTIMAL' : 'INFEASIBLE';
  return {
    status,
    minimumMicroUsd: best ? cost(best) : null,
    winner: best ? { branchId: best.branchId, index: best.index, sizing: best.sizing } : null,
    feasibleCount: branches.reduce((n, b) => n + b.feasible, 0),
    unresolvedCount: unresolved,
    branches,
    limiting: status === 'INFEASIBLE' ? limitingOf(tried) : [],
  };
}
