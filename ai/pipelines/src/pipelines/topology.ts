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

const NO_TEMPLATE = { status: 'none' } as const;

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

export type TopologyInputs = Omit<MapContext, 'catalog' | 'retrieved' | 'capabilities'>;

export async function draftTopology(
  job: { projectId: string },
  deps: Pick<PipelineDeps, 'llm' | 'engine' | 'bundles'>,
  prompts: PromptLibrary,
  budget: RepairBudget,
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: TopologyInputs,
  /** Reads the requirement again for inputs the graph turned out to need; null when the user must be asked. */
  resupply: (required: RequiredInput[]) => TopologyInputs | null = () => null,
): Promise<TopologyOutcome> {
  const { catalog } = deps.bundles;
  const supply = (values: TopologyInputs) => ({
    ...values,
    capabilities: policy.capabilities.map((c) => c.id),
    catalog,
    retrieved,
  });
  const ctx = supply(inputs);
  /** Runs a step, and once more with what the requirement says about the inputs it was missing. */
  const supplied = async <T extends { status: string; requiredInputs?: RequiredInput[] }>(
    step: (context: typeof ctx) => T | Promise<T>,
  ): Promise<T> => {
    const first = await step(ctx);
    if (first.requiredInputs === undefined) return first;
    const more = resupply(first.requiredInputs);
    return more ? step(supply(more)) : first;
  };
  const validate = (doc: ArchitectureDoc) => deps.engine.validate(doc);
  const answer = await ask(deps.llm, prompts, budget, {
    task: 'topology',
    schema: topologyProposalSchema,
    projectId: job.projectId,
    data: topologyData(policy, retrieved, inputs, catalog),
    manifest: retrieved.manifest,
    check: async (proposal) => {
      const result = await supplied((c) => mapProposal(proposal, c));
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
  const template = await supplied(
    async (c) => (await templateFor(retrieved.examples, c, validate)) ?? NO_TEMPLATE,
  );
  if (template.status === 'none') return { status: 'invalid', issues, repairs };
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
