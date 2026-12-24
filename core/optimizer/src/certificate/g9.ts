import type {
  Bundles,
  Certificate,
  ComputedCandidate,
  CoveredRange,
  EngineInput,
  PolicyContext,
  SearchPosition,
  SearchSpace,
} from '@systemcraft/domain';
import { type Branch, byPosition, Search } from '../enumerate/enumerate.js';
import { type Assessed, byRank, inputHash } from '../sizer/assess.js';
import { branchIds, digitsOf } from '../space/positions.js';

// G9 (A§10.8 "Certificates"): checks a finished search again from its stored rows, across all its slices. It trusts no
// status, count or evidence kind the search reported.

type Evidence = Certificate['branches'][number];

export interface SearchClaim {
  status: 'OPTIMAL' | 'INFEASIBLE';
  /** The covered ranges of every slice. */
  covered: readonly CoveredRange[];
  /** The rows of every slice; an agent's proposals are ignored. */
  rows: readonly ComputedCandidate[];
  winnerInputHash?: string;
}

export type Certification =
  | {
      certified: true;
      branches: Evidence[];
      winner: { position: SearchPosition; inputHash: string; costMicroUsd: number } | null;
    }
  | { certified: false; reason: string };

type Row = ComputedCandidate & { position: SearchPosition };
interface Winner {
  row: Row;
  assessed: Assessed;
  costMicroUsd: number;
}

class Refused extends Error {}
const refuse = (reason: string): never => {
  throw new Refused(reason);
};

const at = ({ branchId, index }: SearchPosition): string => `${branchId}[${index}]`;

/** One check per branch: the ranges start at 0, meet exactly and end at the last position. */
function tiles(covered: readonly CoveredRange[], branches: readonly string[], size: number): void {
  const known = new Set(branches);
  const byBranch = new Map<string, CoveredRange[]>();
  for (const range of covered) {
    if (!known.has(range.branchId)) refuse(`${range.branchId} is not a branch of the space`);
    byBranch.set(range.branchId, [...(byBranch.get(range.branchId) ?? []), range]);
  }
  for (const branchId of branches) {
    let next = 0;
    for (const { from, to } of (byBranch.get(branchId) ?? []).sort((a, b) => a.from - b.from)) {
      if (from > next) refuse(`${branchId}[${next},${from}) is not covered`);
      if (from < next) refuse(`${branchId}[${from},${next}) is covered twice`);
      next = to;
    }
    if (next < size) refuse(`${branchId}[${next},${size}) is not covered`);
    if (next > size) refuse(`${branchId} is covered past its last position`);
  }
}

/** The design of a row that was evaluated, checked against the hash it was stored with. */
function designOf(search: Search, branch: Branch, row: Row): EngineInput {
  const input = search.at(branch, row.position.index);
  if (inputHash(input, search.bundles) !== row.inputHash)
    refuse(`${at(row.position)} is stored with another design`);
  return input;
}

/** G1–G4 of a kept row: valid, FEASIBLE, priced as stored and allowed by the policy. */
function replay(search: Search, row: Row): Winner {
  const branch = search.branch(row.position.branchId);
  if ('problem' in branch) return refuse(`${at(row.position)} has no design`);
  const assessed = search.assess(designOf(search, branch, row));
  if (!assessed) return refuse(`${at(row.position)} is not a valid design`);
  const { result, costMicroUsd } = assessed;
  if (result.resultHash !== row.resultHash || costMicroUsd === null)
    return refuse(`${at(row.position)} does not replay to its stored result`);
  if (costMicroUsd !== row.costMicroUsd)
    return refuse(`${at(row.position)} does not replay to its stored cost`);
  if (result.verdict.overall !== 'FEASIBLE') return refuse(`${at(row.position)} is not feasible`);
  const gap = search.blockedBy(assessed);
  if (gap !== null) return refuse(`${at(row.position)} misses the requirement ${gap}`);
  return { row, assessed, costMicroUsd };
}

function winnerOf(search: Search, kept: readonly Row[], claim: SearchClaim): Winner | null {
  const [first] = kept;
  if (claim.status === 'INFEASIBLE')
    return first ? refuse(`${at(first.position)} is feasible`) : null;
  // The order that ranks equal designs: cost, latency, utilisation, then position.
  const cheapest = Math.min(...kept.map((r) => r.costMicroUsd ?? Infinity));
  const [best] = kept
    .filter((r) => r.costMicroUsd === cheapest)
    .map((row) => replay(search, row))
    .sort((a, b) => byRank(a.assessed, b.assessed) || byPosition(a.row.position, b.row.position));
  if (!best) return refuse('No feasible design was stored');
  if (best.row.inputHash !== claim.winnerInputHash)
    return refuse(`${at(best.row.position)} is better than the reported winner`);
  return best;
}

/** Why the positions `[from, to)` need no other look, or a refusal. */
function settled(
  search: Search,
  row: Row,
  to: number,
  bestMicroUsd: number | null,
): 'evaluated' | 'bound' | 'excluded' {
  const { branchId, index: from } = row.position;
  const branch = search.branch(branchId);
  if ('problem' in branch) {
    if (row.resultHash || from !== 0 || !['rejected', 'invalid'].includes(row.decision))
      refuse(`${at(row.position)} has no design`);
    return 'excluded';
  }
  const single = (): void => {
    if (to !== from + 1) refuse(`${branchId}[${from + 1},${to}) has no evidence`);
  };
  const every = (holds: (index: number) => boolean, what: string): void => {
    for (let i = from; i < to; i += 1) if (!holds(i)) refuse(`${branchId}[${i}] is not ${what}`);
  };
  switch (row.decision) {
    case 'kept':
    case 'rejected':
      if (!row.resultHash) {
        if (row.reasonCode !== 'BLOCKED_REQUIREMENT')
          refuse(`${at(row.position)} has no stored result`);
        every((i) => search.designBlock(search.at(branch, i)) !== null, 'against a requirement');
        return 'excluded';
      }
      single();
      designOf(search, branch, row);
      return row.reasonCode === 'BLOCKED_REQUIREMENT' ? 'excluded' : 'evaluated';
    case 'invalid':
      single();
      if (search.assess(designOf(search, branch, row)))
        refuse(`${at(row.position)} is a valid design`);
      return 'excluded';
    case 'duplicate':
      every(
        (i) => search.twinOf(branchId) !== undefined || search.repeats(branch, i),
        'a repeated design',
      );
      return 'excluded';
    case 'pruned':
      every(
        (i) => !!branch.model?.bound(digitsOf(search.space, i), search.limits, bestMicroUsd),
        'ruled out by a bound',
      );
      return 'bound';
    default:
      return refuse(`${at(row.position)} has an unknown price`);
  }
}

export function certify(
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
  claim: SearchClaim,
): Certification {
  const search = new Search(input, space, bundles, policy);
  const branches = branchIds(space);
  try {
    tiles(claim.covered, branches, search.size);
    const rows = claim.rows
      .filter((r): r is Row => r.source === 'enumerator' && r.position !== undefined)
      .sort((a, b) => byPosition(a.position, b.position));
    const winner = winnerOf(
      search,
      rows.filter((r) => r.decision === 'kept'),
      claim,
    );
    const byBranch = new Map<string, Row[]>();
    for (const row of rows) {
      const list = byBranch.get(row.position.branchId);
      if (list) list.push(row);
      else byBranch.set(row.position.branchId, [row]);
    }
    const evidence = branches.map((branchId): Evidence => {
      const list = byBranch.get(branchId) ?? [];
      if (list[0]?.position.index !== 0) refuse(`${branchId}[0] has no evidence`);
      const kinds = new Set<'evaluated' | 'bound' | 'excluded'>();
      list.forEach((row, i) => {
        const to = list[i + 1]?.position.index ?? search.size;
        if (to <= row.position.index) refuse(`${at(row.position)} has two rows`);
        kinds.add(settled(search, row, to, winner?.costMicroUsd ?? null));
      });
      const [only] = [...kinds];
      return {
        branchId,
        evidence: kinds.size === 1 && only ? only : 'mixed',
        ref: `${branchId}[0,${search.size})`,
      };
    });
    return {
      certified: true,
      branches: evidence,
      winner: winner && {
        position: winner.row.position,
        inputHash: winner.row.inputHash,
        costMicroUsd: winner.costMicroUsd,
      },
    };
  } catch (error) {
    if (error instanceof Refused) return { certified: false, reason: error.message };
    throw error;
  }
}
