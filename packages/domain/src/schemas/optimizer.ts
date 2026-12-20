import { z } from 'zod';
import {
  BasisId,
  CandidateId,
  CertificateId,
  CoverageId,
  JobId,
  NodeId,
  ProposalId,
  RunId,
  SearchScopeId,
  Sha256Hex,
} from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { MicroUsd, Timestamp } from './common.js';
import { Constraints, EngineInput, MoveId, TierId } from './graph.js';
import { CapabilityId, TraitId, TraitRule } from './knowledge.js';
import { BasisVersions, FailedCheck, PriceIssue, Regime } from './results.js';

// CONTRACTS §3.5 optimizer and search.

const Count = z.number().int().nonnegative();
const Slice = z.number().int().positive();

/** [A§11.1] */
export const SearchResult = z.discriminatedUnion('status', [
  z.strictObject({
    scopeId: SearchScopeId,
    coverageId: CoverageId,
    status: z.literal('OPTIMAL'),
    winnerRunId: RunId,
    certificateId: CertificateId,
  }),
  z.strictObject({
    scopeId: SearchScopeId,
    coverageId: CoverageId,
    status: z.literal('INFEASIBLE'),
    certificateId: CertificateId,
    limiting: z.array(FailedCheck),
  }),
  z.strictObject({
    scopeId: SearchScopeId,
    coverageId: CoverageId,
    status: z.literal('INCOMPLETE'),
    reason: z.string(),
    bestVerifiedRunId: RunId.optional(),
  }),
]);
export type SearchResult = z.infer<typeof SearchResult>;

/** [GD] */
export const Move = z.strictObject({
  moveId: MoveId,
  targetIds: z.array(z.string()),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});
export type Move = z.infer<typeof Move>;

export const MoveError = z.strictObject({
  code: z.enum(['E_MOVE_PRECONDITION', 'E_MOVE_BLOCKED', 'E_MOVE_UNKNOWN']),
  moveId: MoveId,
  message: z.string(),
  ruleId: z.string().optional(),
});
export type MoveError = z.infer<typeof MoveError>;

export const SizingValues = z.strictObject({
  tier: TierId.optional(),
  replicas: Count.optional(),
  shards: Count.optional(),
  partitions: Count.optional(),
  provisionedUnits: z
    .strictObject({ read: z.number().optional(), write: z.number().optional() })
    .optional(),
  consumers: Count.optional(),
});
export type SizingValues = z.infer<typeof SizingValues>;

export const SizingChoice = SizingValues.extend({ nodeId: NodeId });
export type SizingChoice = z.infer<typeof SizingChoice>;

export const SearchLock = z.strictObject({
  nodeId: NodeId,
  what: z.enum(['tier', 'count', 'variant']),
});
export type SearchLock = z.infer<typeof SearchLock>;

export const MAX_SEARCH_SWITCHES = 8;
export const MAX_TOPOLOGIES = 256;

export const SearchSpace = z.strictObject({
  scopeId: SearchScopeId,
  baseInputHash: Sha256Hex,
  /** ≤ 8 binary switches → ≤ 256 topologies. */
  switches: z
    .array(z.strictObject({ switchId: z.string().min(1), move: Move }))
    .max(MAX_SEARCH_SWITCHES),
  sizing: z.array(z.strictObject({ nodeId: NodeId, choices: z.array(SizingValues) })),
  locks: z.array(SearchLock),
  /** Declared up front, never shrunk after a timeout. */
  omitted: z.array(z.strictObject({ site: z.string(), reason: z.string() })),
  /** maxEvaluations applies per slice (one job). */
  limits: z.strictObject({
    maxTopologies: z.literal(MAX_TOPOLOGIES),
    maxEvaluations: z.number().int().positive(),
  }),
});
export type SearchSpace = z.infer<typeof SearchSpace>;

/**
 * [errata 2026-12-21] What the pure declareSpace() returns: the space without its server ID. The server's
 * declareScope port assigns `scopeId` when it stores the scope; spaceDigest is computed over this shape.
 */
export const DeclaredSpace = SearchSpace.omit({ scopeId: true });
export type DeclaredSpace = z.infer<typeof DeclaredSpace>;

export const SizingTarget = z.strictObject({
  regimes: z.array(Regime),
  feasibilityMode: Constraints.shape.feasibilityMode,
  enforceBudget: z.boolean(),
  locks: z.array(SearchLock),
});
export type SizingTarget = z.infer<typeof SizingTarget>;

const HashedInput = z.strictObject({ input: EngineInput, inputHash: Sha256Hex });

/**
 * [GD] Always carries a valid, editable as-built configuration, even when no feasible sizing exists. The as-built doc
 * is never relabelled feasible; its failed checks travel with it.
 */
export const SizingResult = z.strictObject({
  status: z.enum(['OPTIMAL', 'FEASIBLE_CANDIDATE', 'NO_SOLUTION', 'INCOMPLETE', 'UNPRICED']),
  /** Best feasible if found; otherwise the closest configuration in S. */
  asBuilt: HashedInput,
  best: HashedInput.extend({ costMicroUsd: MicroUsd.nullable() }).nullable(),
  /** [] when feasible. */
  failed: z.array(FailedCheck),
  limiting: z.array(FailedCheck).optional(),
  priceIssues: z.array(PriceIssue).optional(),
  coverage: z.enum(['complete', 'partial']),
  reason: z.string().optional(),
});
export type SizingResult = z.infer<typeof SizingResult>;

/** [GD] The pinned requirement policy every eligibility decision uses (A§9.7 step 4, A§10.8). */
export const PolicyContext = z.strictObject({
  requirementRev: z.number().int().nonnegative().nullable(),
  /** 'proposed' = an unconfirmed revision, or a draft's own extraction. */
  source: z.enum(['confirmed', 'proposed', 'none']),
  capabilities: z.array(
    z.strictObject({
      id: CapabilityId,
      level: z.enum(['must', 'should']),
      predicateId: z.string().min(1),
    }),
  ),
  traits: z.array(TraitId),
  /** MUST / MUST NOT rules that apply to the traits. */
  rules: z.array(TraitRule),
  locks: z.array(SearchLock),
  knowledgeDigest: Sha256Hex,
});
export type PolicyContext = z.infer<typeof PolicyContext>;

/** [GD] Architect scope request (A§10.8). */
export const SpaceRequest = z.strictObject({
  /** The two documented demo spaces (A§8.12.1, A§9.8.1). */
  preset: z.enum(['i1_ingress', 'b10_01']).optional(),
  sites: z.array(z.string()).optional(),
  locks: z.array(SearchLock).optional(),
});
export type SpaceRequest = z.infer<typeof SpaceRequest>;

export const SearchScope = z.strictObject({
  scopeId: SearchScopeId,
  /** null for from_numbers and from_proposal (§3.8 baseline). */
  basisId: BasisId.nullable(),
  baselineRunId: RunId,
  requirementRev: z.number().int().nonnegative().nullable(),
  space: SearchSpace,
  spaceDigest: Sha256Hex,
  policyDigest: Sha256Hex,
  versions: BasisVersions,
  createdAt: Timestamp,
  /** [errata 2026-12-19] The effective policy the search runs under; a continue job inherits it from here. */
  policy: PolicyContext,
  proposalId: ProposalId.nullable(),
  /** /api/meta build.sha of the server that declared it; a new release can't continue it. */
  buildSha: z.string().min(1),
});
export type SearchScope = z.infer<typeof SearchScope>;

/** 'b' + one bit per switch in SearchSpace.switches order ('b' alone when S has no switches). */
export const BRANCH_ID_PATTERN = /^b[01]{0,8}$/;
export const BranchId = z.string().regex(BRANCH_ID_PATTERN, 'Expected a branch ID b[01]{0,8}');
export type BranchId = z.infer<typeof BranchId>;

/** Mixed-radix sizing position inside a branch (declared node order, then choice order, last node fastest). */
export const SearchPosition = z.strictObject({ branchId: BranchId, index: Count });
export type SearchPosition = z.infer<typeof SearchPosition>;

/** Positions [from, to) settled by one job slice: evaluated, excluded or bounded. */
export const CoveredRange = z
  .strictObject({ branchId: BranchId, from: Count, to: Count, slice: Slice })
  .refine((range) => range.from <= range.to, { message: 'from must not exceed to', path: ['to'] });
export type CoveredRange = z.infer<typeof CoveredRange>;

export const SearchCounts = z.strictObject({
  evaluated: Count,
  duplicate: Count,
  excluded: Count,
  boundPruned: Count,
  unresolved: Count,
  unexplored: Count,
});
export type SearchCounts = z.infer<typeof SearchCounts>;

/** Pure and self-contained: what a later job needs to finish the same proof with no model call. */
export const ContinuationRecord = z.strictObject({
  scopeId: SearchScopeId,
  spaceDigest: Sha256Hex,
  policyDigest: Sha256Hex,
  versions: BasisVersions,
  /** 1 for the first job, + 1 per "Continue search" job. */
  slice: Slice,
  /** Next unsettled position in the branch in progress. */
  cursor: SearchPosition.nullable(),
  /** Branches not started, in visiting order. */
  frontier: z.array(z.strictObject({ branchId: BranchId, floorMicroUsd: MicroUsd.nullable() })),
  /** Every slice so far; pairwise disjoint. */
  covered: z.array(CoveredRange),
  /** Best verified eligible FEASIBLE candidate. */
  incumbent: z
    .strictObject({ inputHash: Sha256Hex, position: SearchPosition, costMicroUsd: MicroUsd })
    .nullable(),
  unresolved: z.array(
    z.strictObject({
      inputHash: Sha256Hex,
      position: SearchPosition,
      priceIssues: z.array(PriceIssue),
    }),
  ),
  /** Cumulative over slices. */
  counts: SearchCounts,
  /** Left in this slice. */
  remaining: z.strictObject({ evaluations: Count }),
});
export type ContinuationRecord = z.infer<typeof ContinuationRecord>;

export const CandidateEvent = z.strictObject({
  candidateId: CandidateId,
  source: z.enum(['enumerator', 'agent', 'pinned']),
  /** Absent only for OUTSIDE_SCOPE agent proposals. */
  position: SearchPosition.optional(),
  switchesOn: z.array(z.string()),
  sizing: z.array(SizingChoice),
  inputHash: Sha256Hex,
  resultHash: Sha256Hex.optional(),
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
  costMicroUsd: MicroUsd.optional(),
  evidence: z
    .strictObject({
      pointer: JsonPointer.optional(),
      bound: z.string().optional(),
      ruleId: z.string().optional(),
    })
    .optional(),
});
export type CandidateEvent = z.infer<typeof CandidateEvent>;

/**
 * [errata 2026-12-21] A candidate as the pure enumerate() (or an agent pipeline) produces it: no server ID. The server
 * assigns `candidateId` when it stores the candidate_evals row; streamed and stored candidates are CandidateEvents.
 */
export const ComputedCandidate = CandidateEvent.omit({ candidateId: true });
export type ComputedCandidate = z.infer<typeof ComputedCandidate>;

export const SearchEvent = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('candidate'), candidate: ComputedCandidate }),
  /** After every settled position. */
  z.strictObject({ kind: z.literal('checkpoint'), continuation: ContinuationRecord }),
]);
export type SearchEvent = z.infer<typeof SearchEvent>;

export const CertificateBranch = z.strictObject({
  branchId: BranchId,
  evidence: z.enum(['evaluated', 'bound', 'excluded', 'mixed']),
  ref: z.string(),
});
export type CertificateBranch = z.infer<typeof CertificateBranch>;

export const SearchSummary = z
  .strictObject({
    scopeId: SearchScopeId,
    status: z.enum(['OPTIMAL', 'INFEASIBLE', 'INCOMPLETE']),
    counts: SearchCounts,
    winner: z.strictObject({ inputHash: Sha256Hex, costMicroUsd: MicroUsd }).optional(),
    limiting: z.array(FailedCheck).optional(),
    stopReason: z.enum(['deadline', 'work_cap', 'cancelled', 'unpriced']).optional(),
    /** Evidence for G9; only OPTIMAL and INFEASIBLE. */
    certificate: z
      .strictObject({
        scopeId: SearchScopeId,
        covered: z.array(CoveredRange),
        branches: z.array(CertificateBranch),
      })
      .optional(),
    /** Present exactly when status = INCOMPLETE and stopReason ≠ 'unpriced' (the same snapshot cannot resume it). */
    continuation: ContinuationRecord.optional(),
  })
  .superRefine((summary, ctx) => {
    const incomplete = summary.status === 'INCOMPLETE';
    const resumable = incomplete && summary.stopReason !== 'unpriced';
    if (resumable !== (summary.continuation !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message:
          'continuation is present exactly when status is INCOMPLETE and stopReason is not unpriced',
        path: ['continuation'],
      });
    }
    if (incomplete && summary.certificate !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'an INCOMPLETE search has no certificate',
        path: ['certificate'],
      });
    }
  });
export type SearchSummary = z.infer<typeof SearchSummary>;

export const CoverageRecord = z.strictObject({
  coverageId: CoverageId,
  scopeId: SearchScopeId,
  jobId: JobId,
  slice: Slice,
  counts: SearchCounts,
  complete: z.boolean(),
  /** null when complete or stopped unpriced; "Continue search" resumes from it. */
  continuation: ContinuationRecord.nullable(),
  /** The stored run of the incumbent or winner. */
  incumbentRunId: RunId.nullable(),
});
export type CoverageRecord = z.infer<typeof CoverageRecord>;

export const Certificate = z.strictObject({
  certificateId: CertificateId,
  scopeId: SearchScopeId,
  status: z.enum(['OPTIMAL', 'INFEASIBLE']),
  slices: z.array(z.strictObject({ slice: Slice, jobId: JobId, coverageId: CoverageId })),
  /** Tiles every branch's positions exactly once (G9). */
  covered: z.array(CoveredRange),
  branches: z.array(CertificateBranch),
  winnerRunId: RunId.optional(),
  limiting: z.array(FailedCheck).optional(),
});
export type Certificate = z.infer<typeof Certificate>;
