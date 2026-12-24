import {
  type ArchitectureDoc,
  type InputOrigins,
  type Issue,
  type KnowledgeContext,
  type LlmOrigin,
  type PipelineDeps,
  type PolicyContext,
  topologyProposalSchema,
} from '@systemcraft/domain';
import { topologyData } from '../context/topology.js';
import type { PromptLibrary } from '../prompts.js';
import { type MapContext, mapProposal, type RequiredInput } from '../proposal/map.js';
import { templateFor } from '../templates/reference.js';
import { ask, type AskResult, type RepairBudget } from './repair.js';

// AIA-04: draft stages E and F (§2.9). Ask for a topology, map it (G1), validate it (G2), repair it, or fall back.

type Graph = { doc: ArchitectureDoc; inputOrigins: InputOrigins };
export type TopologyOutcome =
  | ({ status: 'drafted'; versionOrigin: 'ai_draft'; origin: LlmOrigin; repairs: number } & Graph)
  | ({
      status: 'template';
      versionOrigin: 'reference_template';
      referenceId: string;
      title: string;
      /** Why no answer was used. */
      issues: Issue[];
      repairs: number;
    } & Graph)
  /** G0 asks for these; no graph is produced (§2.9 B). */
  | { status: 'missing_inputs'; requiredInputs: RequiredInput[] }
  /** The repairs ran out and no reference system fits. */
  | { status: 'invalid'; issues: Issue[]; repairs: number }
  | Extract<AskResult<never>, { status: 'stopped' }>;

export async function draftTopology(
  job: { projectId: string },
  deps: Pick<PipelineDeps, 'llm' | 'engine' | 'bundles'>,
  prompts: PromptLibrary,
  budget: RepairBudget,
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: Omit<MapContext, 'catalog' | 'retrieved' | 'capabilities'>,
): Promise<TopologyOutcome> {
  const { catalog } = deps.bundles;
  const ctx = {
    ...inputs,
    capabilities: policy.capabilities.map((c) => c.id),
    catalog,
    retrieved,
  };
  const validate = (doc: ArchitectureDoc) => deps.engine.validate(doc);
  const answer = await ask(deps.llm, prompts, budget, {
    task: 'topology',
    schema: topologyProposalSchema,
    projectId: job.projectId,
    data: topologyData(policy, retrieved, inputs, catalog),
    manifest: retrieved.manifest,
    check: async (proposal) => {
      const result = mapProposal(proposal, ctx);
      if (result.status === 'invalid') return { ok: false, issues: result.issues };
      if (result.status === 'ok') {
        const errors = (await validate(result.doc)).filter((i) => i.severity === 'error');
        if (errors.length > 0) return { ok: false, issues: errors };
      }
      return { ok: true, value: result };
    },
  });
  if (answer.status === 'stopped') return answer;
  const { repairs } = answer;
  if (answer.status === 'ok') {
    const { value, origin } = answer;
    if (value.status === 'missing_inputs') return value;
    const { doc, inputOrigins } = value;
    return { status: 'drafted', versionOrigin: 'ai_draft', doc, inputOrigins, origin, repairs };
  }
  const { issues } = answer;
  const template = await templateFor(retrieved.examples, ctx, validate);
  if (!template) return { status: 'invalid', issues, repairs };
  if (template.status === 'missing_inputs') return template;
  const { referenceId, title, doc, inputOrigins } = template;
  return {
    status: 'template',
    versionOrigin: 'reference_template',
    referenceId,
    title,
    doc,
    inputOrigins,
    issues,
    repairs,
  };
}
