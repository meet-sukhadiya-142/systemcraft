import {
  type ClaimSet,
  claimSetSchema,
  type DecisionReportDetail,
  type GroundingContext,
  type GroundingReport,
  type Issue,
  type JobOutcome,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type RenderedAnswer,
  type ScenarioSet,
  type StoredRun,
} from '@systemcraft/domain';
import {
  allowList,
  comparisonsOf,
  factDimensions,
  ground,
  requiredDimensions,
  type TradeOffOption,
  tradeOffs,
} from '@systemcraft/quality';
import { bindFacts } from '../claims/bindings.js';
import { EXPLANATION_UNAVAILABLE, renderDecision, withDecision } from '../claims/decision.js';
import { issueClaims } from '../claims/issue.js';
import { renderAnswer, renderCited, type RenderInput } from '../claims/render.js';
import { reportData } from '../context/report.js';
import type { PromptLibrary } from '../prompts.js';
import { ask, RepairBudget } from './repair.js';

// AID-01 (module 13 §2.3, A§10.7): a stored comparison becomes a report. Its decision and figures are the stored ones;
// the model adds cited pros, cons and notes, and nothing it says can change the decision.

/** Facts any comparison may cite besides those of its own dimension sets. */
const SUPPORTING_DIMENSIONS = ['availability', 'reliability', 'limits', 'performance', 'effort'];
const STEPS = 3;

type Evaluated = TradeOffOption & { runId: string; run: StoredRun };

async function evaluated(set: ScenarioSet, deps: PipelineDeps): Promise<Evaluated[]> {
  const out: Evaluated[] = [];
  for (const { optionId, kind, patch, runId } of set.options) {
    if (runId === null) continue;
    const run = await deps.engine.getRun(runId);
    out.push({ optionId, kind, patch, runId, run, nodes: run.input.doc.nodes });
  }
  return out;
}

const defaultQuestion = (set: ScenarioSet): string =>
  set.kind === 'surge'
    ? 'How does the design cope with the surge, and what should change?'
    : 'Which option fits the targets best?';

const stage = (name: string, label: string, index: number): PipelineEvent => ({
  type: 'stage',
  data: { stage: name, label, index, total: STEPS },
});

/** Withheld items as repair errors: a path and a code, never the text. */
const groundingIssues = ({ withheld }: GroundingReport): Issue[] =>
  withheld.map(({ path, code }) => ({
    code,
    severity: 'error',
    ruleId: 'G7',
    message: 'The item was withheld',
    field: path,
  }));

export const createReportPipeline = (prompts: PromptLibrary): Pipeline =>
  async function* runReport(job, deps): AsyncGenerator<PipelineEvent, JobOutcome, void> {
    if (job.input.kind !== 'report') throw new Error('Not a report job');
    // A retry after a crash finds the report its first attempt saved.
    const saved = job.checkpoint['report'];
    if (typeof saved === 'object' && saved !== null && 'id' in saved && 'status' in saved) {
      return {
        status: saved.status === 'complete' ? 'succeeded' : 'degraded',
        result: { type: 'report', id: String(saved.id) },
      };
    }

    // 1 · The stored comparison, as it is.
    yield stage('load', 'Reading the stored comparison', 1);
    const set = await deps.scenarios.get(job.input.scenarioSetId);
    const question = job.input.question ?? defaultQuestion(set);
    const options = await evaluated(set, deps);
    const runs = options.map(({ optionId, runId, run }) => ({
      optionId,
      runId,
      result: run.result,
    }));
    const { scenarioSetId } = set;
    const issued = issueClaims(runs, { scenarioSetId, deltas: set.comparison.deltas });

    // 2 · Facts about what each option actually runs.
    const dimensions = factDimensions(comparisonsOf(options));
    const { catalog } = deps.bundles;
    const retrieved = deps.knowledge.retrieve({
      task: 'report',
      traits: job.policy.traits,
      capabilities: job.policy.capabilities.map((c) => c.id),
      domain: job.requirement?.spec.domain ?? 'generic',
      scaleBand: 'M',
      variants: [...new Set(options.flatMap((o) => o.nodes.map((n) => n.variant)))].sort(),
      dimensions: [...dimensions, ...SUPPORTING_DIMENSIONS],
      cardIds: [],
    });
    const context: GroundingContext = {
      issuedClaims: issued,
      bindings: bindFacts(
        retrieved.facts,
        options.map(({ optionId, run }) => ({ optionId, doc: run.input.doc })),
        catalog,
        deps.knowledge.k.cards,
      ),
      requiredDimensions: requiredDimensions(options),
      allowList: allowList(
        catalog,
        options.flatMap((o) => o.run.input.doc.nodes.map((n) => n.id)),
      ),
    };
    const bound = new Set(context.bindings.map((b) => b.factId));
    const facts = retrieved.facts.filter((f) => bound.has(f.factId));
    const names: Record<string, string> = {};
    for (const { run } of options) {
      for (const node of run.input.doc.nodes) names[node.id] = node.label;
    }
    for (const { optionId, label } of set.options) names[optionId] = label;
    const input: RenderInput = { issued, runs, facts, names };

    // 3–4 · The model's trade-offs, checked by G6, G7 and G8 and repaired while the job's allowance lasts.
    yield stage('explain', 'Explaining the trade-offs', 2);
    let accepted: GroundingReport | null = null;
    const check = (claims: ClaimSet) => {
      const report = ground(claims, context);
      const coverage = tradeOffs(report, context.requiredDimensions);
      if (coverage.ok) accepted = report;
      return coverage.ok && report.status === 'pass'
        ? { ok: true as const, value: report }
        : { ok: false as const, issues: [...groundingIssues(report), ...coverage.issues] };
    };
    const answer =
      options.length === 0
        ? null
        : await ask(deps.llm, prompts, new RepairBudget(job.remaining.repairs), {
            task: 'report',
            schema: claimSetSchema,
            projectId: job.projectId,
            data: reportData(question, set, options, catalog, facts, context, dimensions),
            manifest: retrieved.manifest,
            check,
          });
    // With G8 met, a statement still withheld after the repairs is left out and counted, not a reason to degrade.
    const grounded: GroundingReport | null = answer?.status === 'ok' ? answer.value : accepted;
    const complete = grounded !== null;
    const problems = answer?.status === 'exhausted' ? answer.issues : [];
    yield {
      type: 'gate',
      data: {
        gate: 'G8',
        status: !complete ? 'degraded' : (answer?.repairs ?? 0) > 0 ? 'repaired' : 'pass',
        details:
          answer?.status === 'stopped'
            ? [{ code: answer.code, message: 'The model gave no usable answer' }]
            : problems.slice(0, 50).map(({ code, message }) => ({ code, message })),
      },
    };

    // 5–6 · Code writes the decision; accepted statements follow it, or a line saying there are none.
    yield stage('render', 'Writing the report', 3);
    // Without a call (every option blocked) there is no answer to take an origin from.
    const origin: RenderedAnswer['origin'] =
      answer?.origin ?? (job.tags.some((t) => t.startsWith('fixture:')) ? 'fixture' : 'live');
    const decision = renderDecision(set, input);
    const explanation: RenderedAnswer = grounded
      ? renderAnswer(grounded, input, origin)
      : { segments: [{ kind: 'text', text: EXPLANATION_UNAVAILABLE }], withheldClaims: 0, origin };
    const prosCons: DecisionReportDetail['prosCons'] = (grounded?.accepted.prosCons ?? []).flatMap(
      ({ optionId, dimension, polarity, text, factIds }) => {
        const segments = renderCited({ text, factIds }, facts);
        if (!segments) return [];
        return [
          { optionId, dimension, polarity, rendered: { segments, withheldClaims: 0, origin } },
        ];
      },
    );
    const none = { accepted: { claimIds: [], prosCons: [], notes: [] }, g8: [] };
    const report: Omit<DecisionReportDetail, 'reportId'> = {
      scenarioSetId,
      question,
      options: set.options,
      comparison: set.comparison,
      prosCons,
      narrative: withDecision(decision, explanation),
      missingDimensions: tradeOffs(grounded ?? none, context.requiredDimensions).missingDimensions,
      status: complete ? 'complete' : 'degraded',
      versions: { ...set.basis.versions, knowledge: retrieved.manifest.knowledgeDigest },
    };
    const id = await deps.store.saveReport(report);
    await deps.checkpoint.save('report', { id, status: report.status });
    return {
      status: complete ? 'succeeded' : 'degraded',
      result: { type: 'report', id },
    };
  };
