import type {
  ArchitectureDoc,
  InputOrigins,
  JobContext,
  PipelineDeps,
  PipelineEvent,
  PolicyContext,
  ProposalRecord,
  ReadyToApply,
} from '@systemcraft/domain';
import { layoutOf } from '../layout/elk.js';

// AIA-05 (§2.7): a design that passed its checks becomes one stored proposal. Only the user's Apply makes a version.

export interface CheckedDesign {
  doc: ArchitectureDoc;
  /** Where every value came from; Apply copies it to the version. */
  inputOrigins: InputOrigins;
  versionOrigin: ReadyToApply['versionOrigin'];
  diffSummary: string;
  checks: ProposalRecord['checks'];
  /** The stored run the checks used, on this same design. */
  checkRunId: string;
  /** What the checks ran under: `draftPolicy` for a draft, `job.policy` for an Architect result. */
  policy: PolicyContext;
  basisId?: string;
  proposedRequirement?: ReadyToApply['proposedRequirement'];
}

/** Names what a draft is, in code's words: a template always says so. */
export function draftSummary(
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges' | 'workload'>,
  template?: { referenceId: string; title: string },
): string {
  const size = `${doc.nodes.length} components and ${doc.edges.length} connections`;
  // D-14: no peak is assumed, so a design for steady traffic says that it is one.
  const steady = doc.workload.peak ? '' : ' for steady traffic (it names no busy period)';
  return template === undefined
    ? `Drafted from the requirement${steady}: ${size}`
    : `Reference template ${template.referenceId}, ${template.title}${steady}: ${size}. The AI draft did not pass its checks.`;
}

/** Lays the design out, stores it once and returns the event that announces it. */
export async function propose(
  job: Pick<JobContext, 'baseVersionId' | 'baseline' | 'destinationHeadVersionId'>,
  deps: Pick<PipelineDeps, 'store'>,
  design: CheckedDesign,
): Promise<{ proposalId: string; event: PipelineEvent }> {
  if (job.destinationHeadVersionId === null) {
    throw new Error('A proposal needs the version it would replace');
  }
  const { doc, basisId, proposedRequirement, ...rest } = design;
  const proposalId = await deps.store.saveProposal({
    ...rest,
    proposedVersionDoc: { ...doc, layout: await layoutOf(doc) },
    baseVersionId: job.baseVersionId,
    // Only an Architect result is measured against a baseline.
    baselineRunId: rest.versionOrigin === 'ai_architect' ? (job.baseline?.runId ?? null) : null,
    destinationHeadVersionId: job.destinationHeadVersionId,
    basisId: basisId ?? null,
    ...(proposedRequirement === undefined ? {} : { proposedRequirement }),
  });
  return {
    proposalId,
    event: { type: 'partial_result', data: { kind: 'proposal', ref: proposalId } },
  };
}
