import type {
  ArchitectureDoc,
  BranchId,
  Bundles,
  JobContext,
  Move,
  ProposalRecord,
  SearchScope,
  SearchSpace,
  SearchSummary,
  SizingChoice,
  ValidResult,
} from '@systemcraft/domain';
import { applyMove } from '../moves/apply-move.js';
import { sizingDiff } from '../sizer/choices.js';
import { switchesOn } from '../space/positions.js';
import { cheaperDesign } from './g10.js';

const TEXT: Readonly<Partial<Record<Move['moveId'], (site: string, move: Move) => string>>> = {
  apigw_to_alb: (site) => `replace ${site} with an Application Load Balancer`,
  apigw_rest_to_http: (site) => `change ${site} from a REST to an HTTP API`,
  swap: (site, move) => `change ${site} to ${String(move.params['target'])}`,
  add_cache: (site) => `add a cache in front of ${site}`,
  make_async_via_queue: (site) => `put a queue on ${site}`,
  dynamo_capacity_mode: (site) => `use provisioned capacity for ${site}`,
  enable_multi_az: (site) => `run ${site} in several zones`,
};

const sizeText = ({ nodeId, tier, replicas, shards }: SizingChoice): string => {
  const count = replicas ?? shards;
  const parts = [...(count === undefined ? [] : [`${count} ×`]), ...(tier ? [tier] : [])];
  return `size ${nodeId} at ${parts.join(' ')}`;
};

/** What changes from the baseline to a design of the space, for a person to read. */
export function changesOf(
  base: ArchitectureDoc,
  space: SearchSpace,
  branchId: BranchId,
  doc: ArchitectureDoc,
  bundles: Bundles,
): string {
  const moves = switchesOn(space, branchId);
  // Sizes are compared after the moves, so a component a move added is not reported as resized.
  const moved = moves.reduce((current, { move }) => {
    const next = applyMove(current, move);
    return 'nodes' in next ? next : current;
  }, base);
  const text = [
    ...moves.map(({ move }) => TEXT[move.moveId]?.(move.targetIds[0] ?? '', move) ?? move.moveId),
    ...sizingDiff(moved, doc, bundles).map(sizeText),
  ].join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The proposal of a proved search (A§10.8 step 6), or null when it does not strictly improve on a priced baseline.
 * Apply offers it only with the certificate stored beside it.
 */
export function winnerProposal(
  job: Pick<JobContext, 'baseVersionId' | 'baseline' | 'destinationHeadVersionId' | 'proposal'>,
  scope: SearchScope,
  summary: SearchSummary,
  baseline: ValidResult,
  winner: { runId: string; doc: ArchitectureDoc },
  bundles: Bundles,
): ProposalRecord | null {
  if (summary.status !== 'OPTIMAL' || !summary.winner || baseline.cost.status !== 'AVAILABLE')
    return null;
  if (!job.baseline || !job.destinationHeadVersionId) return null;
  if (!cheaperDesign(baseline, summary).alternative) return null;
  return {
    proposedVersionDoc: winner.doc,
    diffSummary: changesOf(
      job.baseline.input.doc,
      scope.space,
      summary.winner.position.branchId,
      winner.doc,
      bundles,
    ),
    versionOrigin: 'ai_architect',
    inputOrigins: job.baseline.inputOrigins,
    baseVersionId: job.baseVersionId,
    baselineRunId: scope.baselineRunId,
    destinationHeadVersionId: job.destinationHeadVersionId,
    basisId: scope.basisId,
    ...(job.proposal?.proposedRequirement
      ? { proposedRequirement: job.proposal.proposedRequirement }
      : {}),
    checks: (['G2', 'G3', 'G4', 'G9'] as const).map((gate) => ({ gate, status: 'pass' as const })),
    checkRunId: winner.runId,
    policy: scope.policy,
  };
}
