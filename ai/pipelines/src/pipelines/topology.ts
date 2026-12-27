import {
  type ArchitectureDoc,
  type InputOrigins,
  type Issue,
  type KnowledgeContext,
  type JobContext,
  LABEL_MAX,
  type LlmOrigin,
  type LlmPort,
  type PipelineDeps,
  type PolicyContext,
  type RequirementSpec,
  type TopologyProposal,
  topologyProposalSchema,
} from '@systemcraft/domain';
import { type SaidShares, withTrafficShares } from '@systemcraft/knowledge';
import { z } from 'zod';
import { topologyData } from '../context/topology.js';
import type { PromptLibrary } from '../prompts.js';
import {
  type MapContext,
  mapProposal,
  type MapResult,
  type RequiredInput,
} from '../proposal/map.js';
import { withClientShares } from '../proposal/clients.js';
import { withFigures } from '../proposal/figures.js';
import { templateFor } from '../templates/reference.js';
import { ask, type AskResult, type Checked, type RepairBudget } from './repair.js';
import { beforeWrapUp } from './wrap-up.js';

// AIA-04: draft stages E and F (§2.9). Ask for a topology, map it (G1), validate it (G2), repair it, or fall back.

/** A repair is only asked for when one that takes this much longer than the last answer still leaves time to explain. */
const SLOWER = 1.3;
const EXPLAIN_MS = 20_000;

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

/** Long labels and reasons are trimmed, not refused: they carry no decision, and a refusal costs the whole graph. */
export const clippedTopology = z.preprocess((answer) => {
  const clip = (value: unknown, limits: Readonly<Record<string, number>>): unknown => {
    if (Array.isArray(value)) return value.map((item) => clip(item, limits));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        typeof inner === 'string' && limits[key] !== undefined
          ? inner.slice(0, limits[key]).trim()
          : clip(inner, limits),
      ]),
    );
  };
  return clip(answer, { label: LABEL_MAX, purpose: 200, text: 600 });
}, topologyProposalSchema);

/** What the checks say about one valid answer. */
export interface Judged {
  /** Must-haves it does not provide. */
  gaps: Issue[];
  /** Components far beyond what any size of them carries, and by how much the worst one is. */
  overloaded: Issue[];
  overload: number;
}
const FINE: Judged = { gaps: [], overloaded: [], overload: 0 };

export type TopologyInputs = Omit<MapContext, 'catalog' | 'retrieved' | 'capabilities'>;

export async function draftTopology(
  job: Pick<JobContext, 'projectId' | 'signal' | 'attemptDeadline'>,
  deps: Pick<PipelineDeps, 'llm' | 'engine' | 'bundles'>,
  prompts: PromptLibrary,
  budget: RepairBudget,
  requirement: Pick<RequirementSpec, 'domain' | 'summary' | 'unmapped'>,
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: TopologyInputs,
  judge: (doc: ArchitectureDoc) => Promise<Judged> = () => Promise.resolve(FINE),
  /** Reads the requirement again for inputs the graph turned out to need; null when the user must be asked. */
  resupply: (required: RequiredInput[]) => TopologyInputs | null = () => null,
  /** Percentages of the requirement that say how much takes a side path. */
  shares: SaidShares['shares'] = [],
  /** What an answer must not draw, checked before anything is asked for it. Sent back once, like the other problems. */
  unwanted: (proposal: TopologyProposal) => Issue[] = () => [],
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
  /** Code sets the traffic of the side paths, whatever the answer says, before anything is sized or checked. */
  const system = { domain: requirement.domain, capabilities: ctx.capabilities };
  /** The best valid answer so far, first: a repair can only improve on it. A must-have outweighs any overload. */
  const best: { graph: Graph; origin: LlmOrigin; judged: Judged }[] = [];
  const isBetter = (now: Judged, than: Judged) =>
    now.gaps.length < than.gaps.length ||
    (now.gaps.length === than.gaps.length && now.overload < than.overload);
  /** What was already sent back, so the same problems are not paid for again. */
  const sent = new Set<string>();
  /** What an answer with something unwanted still needs, for when no better answer comes. */
  let asIs: Extract<MapResult, { status: 'missing_inputs' }> | undefined;
  let asked = Date.now();
  let lastOrigin: LlmOrigin = 'live';
  const llm: LlmPort = {
    async call(request) {
      asked = Date.now();
      const reply = await deps.llm.call(request);
      lastOrigin = reply.origin;
      return reply;
    },
  };
  const timeForAnother = () => {
    const took = Date.now() - asked;
    return Date.now() + took * SLOWER + EXPLAIN_MS < Date.parse(job.attemptDeadline);
  };
  const asking = ask(llm, prompts, budget, {
    task: 'topology',
    schema: clippedTopology,
    projectId: job.projectId,
    data: topologyData(requirement, policy, retrieved, inputs, catalog),
    manifest: retrieved.manifest,
    check: async (proposal): Promise<Checked<Exclude<MapResult, { status: 'invalid' }>>> => {
      const mapped = await supplied((c) => mapProposal(proposal, c));
      if (mapped.status === 'invalid') return { ok: false, issues: mapped.issues };
      if (mapped.status === 'ok') {
        const shared = withClientShares(
          withTrafficShares(mapped, system, mapped.uses, {
            shares,
            purposes: mapped.purposes,
            messagesAreTheWork: inputs.figures?.messagesAreTheWork === true,
          }),
          inputs.figures?.people,
        );
        const result = withFigures(shared, inputs.figures, catalog);
        const errors = (await validate(result.doc)).filter((i) => i.severity === 'error');
        if (errors.length > 0) return { ok: false, issues: errors };
        const judged = await judge(result.doc);
        const issues = [...judged.gaps, ...judged.overloaded];
        if (issues.length === 0) return { ok: true, value: result };
        // Whichever component it is, an overload that comes back is the same problem.
        const codes = [...new Set(issues.map((i) => i.code))].sort().join();
        const repeated = sent.has(codes);
        sent.add(codes);
        if (!best[0] || isBetter(judged, best[0].judged))
          best.unshift({
            graph: { doc: result.doc, inputOrigins: result.inputOrigins },
            origin: lastOrigin,
            judged,
          });
        // The same gaps again would be paid for a third time; and a repair must not cost the design it improves.
        if (!repeated && timeForAnother()) return { ok: false, issues };
        const [kept] = best;
        return {
          ok: true,
          value: kept ? { status: 'ok', ...kept.graph, uses: {}, purposes: {} } : result,
        };
      }
      // Before the user is asked for the limits of something the text does not have.
      const refused = unwanted(proposal);
      if (refused.length > 0 && !asIs && timeForAnother()) {
        asIs = mapped;
        for (const { code } of refused) sent.add(code);
        return { ok: false, issues: refused };
      }
      return { ok: true, value: mapped };
    },
  });
  const answer = await beforeWrapUp(asking, job.signal);
  const [kept] = best;
  if (kept && answer?.status !== 'ok') {
    const { graph, origin } = kept;
    const repairs = answer?.repairs ?? 1;
    return { status: 'drafted', versionOrigin: 'ai_draft', ...graph, origin, repairs };
  }
  if (asIs && answer?.status !== 'ok') return asIs;
  if (!answer) {
    return {
      status: 'stopped',
      reason: 'error',
      code: 'E_DEADLINE',
      origin: lastOrigin,
      repairs: 0,
    };
  }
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
  const { referenceId, title, doc, inputOrigins } = withFigures(
    withTrafficShares(template, system),
    inputs.figures,
    catalog,
  );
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
