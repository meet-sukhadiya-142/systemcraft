import {
  type ArchitectureDoc,
  type BranchId,
  type Bundles,
  type ComputedCandidate,
  type ContinuationRecord,
  type CoveredRange,
  type EngineInput,
  type EnumerateControl,
  type FailedCheck,
  hashCanonical,
  type PolicyContext,
  type ScenarioVersions,
  type SearchEvent,
  type SearchPosition,
  type SearchSpace,
  type SearchSummary,
  type SizingTarget,
} from '@systemcraft/domain';
import { versionsOf } from '@systemcraft/engine';
import { blockedByDesign, eligibility, policyDigest } from '@systemcraft/knowledge';
import { type Bound, type BranchBounds, boundsOf, type Limits } from '../bounds/bounds.js';
import { type Assessed, assess, byRank, inputHash } from '../sizer/assess.js';
import { applySizing } from '../sizer/choices.js';
import {
  branchIds,
  digitsOf,
  lockedPolicy,
  type MoveProblem,
  positionsPerBranch,
  sizable,
  sizesAt,
  switchesOn,
  topologyOf,
  totalPositions,
} from '../space/positions.js';
import {
  compareDistance,
  type Distance,
  distanceAtBest,
  distanceOf,
  figuresOf,
  nearestMisses,
} from './limiting.js';

// The exhaustive, resumable search over a declared space (A§10.8 step 3, CONTRACTS §3.5). Pure: the caller stops it
// through `next({ stop })`, and `remaining.evaluations` caps the work.

/** Closest failures tried when the space has no feasible design. */
const MAX_CLOSEST = 64;
/** Unpriced designs read for their nearest misses. */
const MAX_NEAREST = 400;
/** Engine runs spent on ordering the branches by their floor; the ones after that keep their ID order, last. */
const MAX_FLOOR_PROBES = 256;

type Counted = keyof ContinuationRecord['counts'];
type Row = Omit<ComputedCandidate, 'source' | 'switchesOn' | 'sizing' | 'position'>;

export const spaceDigest = (space: SearchSpace): string => hashCanonical(space);

export interface Branch {
  doc: ArchitectureDoc;
  applies: boolean[];
  readonly model: BranchBounds | null;
}

const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const byPosition = (a: SearchPosition, b: SearchPosition): number =>
  text(a.branchId, b.branchId) || a.index - b.index;

/** Everything about the space that does not change while it is searched. */
export class Search {
  readonly policy: PolicyContext;
  readonly size: number;
  readonly limits: Limits;
  readonly target: SizingTarget;
  readonly baseHash: string;
  private readonly branches = new Map<BranchId, Branch | { problem: MoveProblem }>();
  private twins: Map<BranchId, BranchId> | null = null;

  constructor(
    readonly input: EngineInput,
    readonly space: SearchSpace,
    readonly bundles: Bundles,
    policy: PolicyContext,
  ) {
    this.policy = lockedPolicy(policy, space);
    this.size = positionsPerBranch(space);
    const { constraints } = input.doc;
    this.limits = {
      strict: constraints.feasibilityMode === 'healthy_only',
      maxLatencyMs: constraints.maxLatencyMs,
      budgetMicroUsd: Math.ceil(constraints.monthlyBudgetUsd * 1_000_000),
    };
    this.target = {
      regimes: [],
      feasibilityMode: constraints.feasibilityMode,
      enforceBudget: true,
      locks: [],
    };
    this.baseHash = inputHash(input, bundles);
  }

  branch(id: BranchId): Branch | { problem: MoveProblem } {
    const known = this.branches.get(id);
    if (known) return known;
    const topology = topologyOf(this.input.doc, this.space, id, this.policy, this.bundles);
    let branch: Branch | { problem: MoveProblem } = topology as { problem: MoveProblem };
    if ('doc' in topology) {
      const { input, space, bundles } = this;
      const { doc } = topology;
      const applies = sizable(space, input.doc, doc);
      let model: BranchBounds | null | undefined;
      branch = {
        doc,
        applies,
        // Built when first read: a branch that repeats another never needs its bounds.
        get model() {
          return (model ??= boundsOf(input, space, doc, applies, bundles));
        },
      };
    }
    this.branches.set(id, branch);
    return branch;
  }

  /** The first branch in ID order that ends in the same design, when it is another one. */
  twinOf(id: BranchId): BranchId | undefined {
    if (!this.twins) {
      this.twins = new Map();
      const first = new Map<string, BranchId>();
      for (const branchId of branchIds(this.space)) {
        const branch = this.branch(branchId);
        if ('problem' in branch) continue;
        // Sizes are compared at one position, since every declared size overwrites the branch's own.
        const hash = inputHash(this.at(branch, 0), this.bundles);
        const twin = first.get(hash);
        if (twin === undefined) first.set(hash, branchId);
        else this.twins.set(branchId, twin);
      }
    }
    return this.twins.get(id);
  }

  at(branch: Branch, index: number): EngineInput {
    const sizes = sizesAt(this.space, branch.applies, digitsOf(this.space, index));
    return { ...this.input, doc: applySizing(branch.doc, sizes, this.bundles) };
  }

  /** Whether another position of the branch already has this design, because a resized node is gone. */
  repeats(branch: Branch, index: number): boolean {
    return digitsOf(this.space, index).some((digit, i) => digit > 0 && !branch.applies[i]);
  }

  assess(input: EngineInput): Assessed | null {
    return assess(input, this.target, this.bundles);
  }

  /** A requirement the design at a position breaks whatever its load. */
  designBlock(input: EngineInput): string | null {
    return blockedByDesign(input.doc, this.policy, this.bundles);
  }

  blockedBy(a: Assessed): string | null {
    const report = eligibility(a.input.doc, a.result, this.policy, this.bundles);
    if (report.eligible) return null;
    return report.gaps[0]?.capabilityId ?? report.violations[0]?.ruleId ?? 'policy';
  }
}

/** The record a search starts from. `versions.knowledge` is the policy's knowledge digest unless the caller names it. */
export function startRecord(
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
  versions?: ScenarioVersions,
): ContinuationRecord {
  return begin(new Search(input, space, bundles, policy), policy, versions);
}

function begin(
  search: Search,
  policy: PolicyContext,
  versions?: ScenarioVersions,
): ContinuationRecord {
  const { space, bundles } = search;
  const { engine, catalog, pricingSnapshot, assumptions } = versionsOf(bundles);
  return {
    scopeId: space.scopeId,
    spaceDigest: spaceDigest(space),
    policyDigest: policyDigest(policy),
    versions: versions ?? {
      engine,
      catalog,
      pricingSnapshot,
      assumptions,
      knowledge: policy.knowledgeDigest,
    },
    slice: 1,
    cursor: null,
    frontier: branchIds(space).map((branchId) => ({ branchId, floorMicroUsd: null })),
    covered: [],
    incumbent: null,
    unresolved: [],
    counts: {
      evaluated: 0,
      duplicate: 0,
      excluded: 0,
      boundPruned: 0,
      unresolved: 0,
      unexplored: totalPositions(space),
    },
    remaining: { evaluations: space.limits.maxEvaluations },
  };
}

/**
 * The branches by their floor, so a cheap design is found early and rules out the rest. It takes many engine runs, so
 * the search does it as its first step, on its own thread, and not `startRecord`.
 */
function ranked(search: Search): ContinuationRecord['frontier'] {
  let probes = 0;
  return branchIds(search.space)
    .map((branchId) => {
      const branch = search.branch(branchId);
      const settled = 'problem' in branch || search.twinOf(branchId) !== undefined;
      if (settled || probes >= MAX_FLOOR_PROBES) return { branchId, floorMicroUsd: null };
      probes += branch.model?.probes ?? 0;
      return { branchId, floorMicroUsd: branch.model?.floorMicroUsd ?? null };
    })
    .sort(
      (a, b) =>
        Number(a.floorMicroUsd === null) - Number(b.floorMicroUsd === null) ||
        (a.floorMicroUsd ?? 0) - (b.floorMicroUsd ?? 0) ||
        text(a.branchId, b.branchId),
    );
}

/** The record for "Continue search": the next slice with a fresh allowance. A retry passes the old record as it is. */
export const nextSlice = (
  record: ContinuationRecord,
  maxEvaluations: number,
): ContinuationRecord => ({
  ...record,
  slice: record.slice + 1,
  remaining: { evaluations: maxEvaluations },
});

function cover(covered: readonly CoveredRange[], next: CoveredRange): CoveredRange[] {
  const last = covered.at(-1);
  return last &&
    last.branchId === next.branchId &&
    last.slice === next.slice &&
    last.to === next.from
    ? [...covered.slice(0, -1), { ...last, to: next.to }]
    : [...covered, next];
}

const FAILED = {
  throughput: 'FAIL_THROUGHPUT',
  latency: 'FAIL_LATENCY',
  budget: 'FAIL_BUDGET',
} as const;

/**
 * Settles every position of `space` once, in branch order, and yields one row for each evaluation and each settled
 * range. A row with a `resultHash`, or for one invalid design, covers its own position; any other row covers the
 * positions up to the next row or the end of its branch.
 */
export function* enumerate(
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
  resume?: ContinuationRecord,
): Generator<SearchEvent, SearchSummary, EnumerateControl | undefined> {
  const search = new Search(input, space, bundles, policy);
  let state = resume ?? begin(search, policy);
  if (state.covered.length === 0) state = { ...state, frontier: ranked(search) };
  const tried = new Map<string, Assessed | null>();
  const settledBy = new Map<BranchId, Set<'evaluated' | 'bound' | 'excluded'>>();
  let best: { assessed: Assessed; position: SearchPosition } | null = null;
  if (state.incumbent) {
    const { position } = state.incumbent;
    const branch = search.branch(position.branchId);
    const assessed = 'problem' in branch ? null : search.assess(search.at(branch, position.index));
    if (assessed) best = { assessed, position };
  }

  const incomplete = (stopReason: NonNullable<SearchSummary['stopReason']>): SearchSummary =>
    interrupted(state, stopReason);

  while (state.frontier[0]) {
    const { branchId } = state.frontier[0];
    const branch = search.branch(branchId);
    let index = state.cursor?.branchId === branchId ? state.cursor.index : 0;
    while (index < search.size) {
      const position = { branchId, index };
      let to = index + 1;
      let counted: Counted;
      let row: Row;
      let sizing: ComputedCandidate['sizing'] = [];
      let assessed: Assessed | null = null;
      let evaluated = false;
      let wins = false;

      const twin = search.twinOf(branchId);
      if ('problem' in branch) {
        const { kind, ruleId, message } = branch.problem;
        const blocked = kind === 'blocked';
        to = search.size;
        counted = 'excluded';
        // No design was built, so the row names the baseline.
        row = {
          inputHash: search.baseHash,
          decision: blocked ? 'rejected' : 'invalid',
          reasonCode: blocked ? 'BLOCKED_REQUIREMENT' : 'INVALID_GRAPH',
          evidence: { pointer: message, ...(ruleId ? { ruleId } : {}) },
        };
      } else {
        const digits = digitsOf(space, index);
        sizing = sizesAt(space, branch.applies, digits);
        const candidate = search.at(branch, index);
        const hash = inputHash(candidate, bundles);
        const incumbentCost = state.incumbent?.costMicroUsd ?? null;
        const boundAt = (i: number): Bound | null =>
          branch.model?.bound(digitsOf(space, i), search.limits, incumbentCost) ?? null;
        const repeated = twin !== undefined || search.repeats(branch, index);
        const bound = repeated ? null : boundAt(index);
        const broken = repeated || bound ? null : search.designBlock(candidate);
        if (repeated) {
          if (twin !== undefined) to = search.size;
          else while (to < search.size && search.repeats(branch, to)) to += 1;
          counted = 'duplicate';
          row = {
            inputHash: hash,
            decision: 'duplicate',
            reasonCode: 'DUPLICATE_HASH',
            evidence: { pointer: twin ?? branchId },
          };
        } else if (bound) {
          while (
            to < search.size &&
            !search.repeats(branch, to) &&
            boundAt(to)?.reasonCode === bound.reasonCode
          )
            to += 1;
          counted = 'boundPruned';
          row = {
            inputHash: hash,
            decision: 'pruned',
            reasonCode: bound.reasonCode,
            evidence: { bound: bound.text },
          };
        } else if (broken !== null) {
          while (
            to < search.size &&
            !search.repeats(branch, to) &&
            !boundAt(to) &&
            search.designBlock(search.at(branch, to)) === broken
          )
            to += 1;
          counted = 'excluded';
          row = {
            inputHash: hash,
            decision: 'rejected',
            reasonCode: 'BLOCKED_REQUIREMENT',
            evidence: { ruleId: broken },
          };
        } else {
          if (state.remaining.evaluations <= 0) {
            state = { ...state, cursor: position };
            return incomplete('work_cap');
          }
          evaluated = true;
          assessed = search.assess(candidate);
          tried.set(`${branchId}:${index}`, assessed);
          if (!assessed) {
            counted = 'excluded';
            row = { inputHash: hash, decision: 'invalid', reasonCode: 'INVALID_GRAPH' };
          } else {
            const { result } = assessed;
            const measured = {
              inputHash: hash,
              resultHash: result.resultHash,
              verdict: result.verdict.overall,
              ...(assessed.costMicroUsd === null ? {} : { costMicroUsd: assessed.costMicroUsd }),
            };
            const ruleId = search.blockedBy(assessed);
            const failed = assessed.failed;
            const reason = (['throughput', 'latency', 'budget'] as const).flatMap((check) =>
              failed.filter((f) => f.check === check).slice(0, 1),
            )[0];
            if (ruleId !== null) {
              counted = 'excluded';
              row = {
                ...measured,
                decision: 'rejected',
                reasonCode: 'BLOCKED_REQUIREMENT',
                evidence: { ruleId },
              };
              tried.set(`${branchId}:${index}`, null);
            } else if (reason) {
              counted = 'evaluated';
              row = {
                ...measured,
                decision: 'rejected',
                reasonCode: FAILED[reason.check],
                evidence: { pointer: reason.evidencePointer },
              };
            } else if (assessed.costMicroUsd === null) {
              counted = 'unresolved';
              row = { ...measured, decision: 'unresolved', reasonCode: 'UNPRICED' };
            } else {
              counted = 'evaluated';
              wins =
                !best ||
                (byRank(assessed, best.assessed) || byPosition(position, best.position)) < 0;
              row = {
                ...measured,
                decision: 'kept',
                reasonCode: wins ? 'FEASIBLE_BEST' : 'FEASIBLE_NOT_BEST',
              };
            }
          }
        }
      }

      const first = yield {
        kind: 'candidate',
        candidate: {
          source: 'enumerator',
          position,
          switchesOn: switchesOn(space, branchId).map((s) => s.switchId),
          sizing,
          ...row,
        },
      };

      const width = to - index;
      if (wins && assessed) best = { assessed, position };
      const issues =
        counted === 'unresolved' && assessed?.result.cost.status === 'UNAVAILABLE'
          ? [assessed.result.cost.reason]
          : null;
      state = {
        ...state,
        cursor: to < search.size ? { branchId, index: to } : null,
        frontier: to < search.size ? state.frontier : state.frontier.slice(1),
        covered: cover(state.covered, { branchId, from: index, to, slice: state.slice }),
        incumbent:
          wins && assessed && assessed.costMicroUsd !== null
            ? { inputHash: row.inputHash, position, costMicroUsd: assessed.costMicroUsd }
            : state.incumbent,
        unresolved: issues
          ? [...state.unresolved, { inputHash: row.inputHash, position, priceIssues: issues }]
          : state.unresolved,
        counts: {
          ...state.counts,
          [counted]: state.counts[counted] + width,
          unexplored: state.counts.unexplored - width,
        },
        remaining: { evaluations: state.remaining.evaluations - (evaluated ? 1 : 0) },
      };
      const kinds = settledBy.get(branchId) ?? new Set();
      kinds.add(
        counted === 'boundPruned'
          ? 'bound'
          : evaluated && counted !== 'excluded'
            ? 'evaluated'
            : 'excluded',
      );
      settledBy.set(branchId, kinds);

      const second = yield { kind: 'checkpoint', continuation: state };
      const stop = first?.stop ?? second?.stop;
      if (stop && state.frontier.length > 0) return incomplete(stop);
      index = to;
    }
  }

  if (state.unresolved.length > 0) return incomplete('unpriced');
  const certificate = {
    scopeId: space.scopeId,
    covered: state.covered,
    branches: branchIds(space).map((branchId) => {
      const kinds = settledBy.get(branchId);
      const earlier = state.covered.some((c) => c.branchId === branchId && c.slice < state.slice);
      const [only] = [...(kinds ?? [])];
      return {
        branchId,
        evidence: !earlier && kinds?.size === 1 && only ? only : ('mixed' as const),
        ref: `${branchId}[0,${search.size})`,
      };
    }),
  };
  const done = { scopeId: space.scopeId, counts: state.counts, certificate };
  return state.incumbent
    ? { ...done, status: 'OPTIMAL', winner: pick(state.incumbent) }
    : { ...done, status: 'INFEASIBLE', limiting: limitingOf(search, tried) };
}

/** What a search stopped from outside reports, from its last checkpoint. */
export const interrupted = (
  record: ContinuationRecord,
  stopReason?: NonNullable<SearchSummary['stopReason']>,
): SearchSummary => ({
  scopeId: record.scopeId,
  status: 'INCOMPLETE',
  counts: record.counts,
  ...(record.incumbent ? { winner: pick(record.incumbent) } : {}),
  ...(stopReason ? { stopReason } : {}),
  continuation: record,
});

const pick = (incumbent: NonNullable<ContinuationRecord['incumbent']>) => ({
  inputHash: incumbent.inputHash,
  costMicroUsd: incumbent.costMicroUsd,
  position: incumbent.position,
});

/**
 * The closest failure of an infeasible space. It depends on the space alone, not on the order of the search or on where
 * it was interrupted: bounds pick which pruned designs could be closest, and those are evaluated.
 */
function limitingOf(search: Search, tried: Map<string, Assessed | null>): FailedCheck[] {
  /** Null for a design that is invalid or blocked by a requirement. */
  const read = (branch: Branch, position: SearchPosition): Assessed | null => {
    const key = `${position.branchId}:${position.index}`;
    const known = tried.get(key);
    if (known !== undefined) return known;
    const assessed = search.assess(search.at(branch, position.index));
    const usable = assessed && search.blockedBy(assessed) === null ? assessed : null;
    tried.set(key, usable);
    return usable;
  };
  const open: { branch: Branch; position: SearchPosition }[] = [];
  /** The nearest estimates in order, at most `MAX_CLOSEST`. */
  const near: { branch: Branch; position: SearchPosition; at: Distance }[] = [];
  let unpriced = false;
  for (const branchId of branchIds(search.space)) {
    const branch = search.branch(branchId);
    if ('problem' in branch || search.twinOf(branchId) !== undefined) continue;
    const { model } = branch;
    if (model && model.floorMicroUsd === null) unpriced = true;
    for (let index = 0; index < search.size; index += 1) {
      if (search.repeats(branch, index)) continue;
      const position = { branchId, index };
      if (!model || model.floorMicroUsd === null) {
        open.push({ branch, position });
        continue;
      }
      const at = distanceAtBest(model.estimate(digitsOf(search.space, index)), search.limits);
      const last = near.at(-1);
      if (near.length === MAX_CLOSEST && last && compareDistance(at, last.at) >= 0) continue;
      let low = near.length;
      while (low > 0 && compareDistance(at, near[low - 1]?.at ?? at) < 0) low -= 1;
      near.splice(low, 0, { branch, position, at });
      if (near.length > MAX_CLOSEST) near.pop();
    }
  }

  let closest: { a: Assessed; at: Distance; position: SearchPosition } | null = null;
  const seen: Assessed[] = [];
  const consider = (branch: Branch, position: SearchPosition): void => {
    const a = read(branch, position);
    if (!a) return;
    seen.push(a);
    if (a.costMicroUsd === null) unpriced = true;
    const at = distanceOf(a);
    if (!closest || (compareDistance(at, closest.at) || byPosition(position, closest.position)) < 0)
      closest = { a, at, position };
  };
  const listed = unpriced ? open.slice(0, MAX_NEAREST) : open;
  for (const { branch, position } of listed) consider(branch, position);
  for (const { branch, position, at } of near) {
    const found = closest as { at: Distance } | null;
    if (!unpriced && found && compareDistance(at, found.at) > 0) break;
    consider(branch, position);
  }
  if (unpriced) return nearestMisses(seen);
  const found = closest as { a: Assessed } | null;
  return found ? figuresOf(found.a) : [];
}
