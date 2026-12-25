import {
  type ArchitectureDoc,
  type ComputedFinding,
  type GroundingContext,
  type Issue,
  type JobContext,
  type JobOutcome,
  type Knowledge,
  type LlmOrigin,
  type Move,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type ReviewFindings,
  reviewFindingsSchema,
} from '@systemcraft/domain';
import { FACT_DIMENSIONS, knowledgeSubset } from '@systemcraft/knowledge';
import { legalMoves } from '@systemcraft/optimizer';
import { allowList, checklist, coverage, ground } from '@systemcraft/quality';
import { bindFacts } from '../claims/bindings.js';
import { claimCatalog } from '../claims/catalog.js';
import { issueClaims } from '../claims/issue.js';
import { renderAnswer, renderCited, type RenderInput } from '../claims/render.js';
import { componentsOf, reviewData, reviewFacts } from '../context/review.js';
import type { PromptLibrary } from '../prompts.js';
import { failed, gate, unavailable } from './outcomes.js';
import { ask, RepairBudget } from './repair.js';
import { beforeWrapUp } from './wrap-up.js';
import { namesOf } from '../proposal/palette.js';

// AID-03 (module 13 §2.6, A§10.9): an advisory second opinion on a stored design, for what the rule checks cannot judge.
// It is blind to how the design was made, changes nothing, and names only what code can check and cite.

const STEPS = 3;

const stage = (name: string, label: string, index: number): PipelineEvent => ({
  type: 'stage',
  data: { stage: name, label, index, total: STEPS },
});

type Proposed = ReviewFindings['findings'][number];
interface Kept {
  finding: Proposed;
  nodeIds: string[];
  fix: Move | undefined;
}
interface Checked {
  kept: Kept[];
  issues: Issue[];
}

interface Subject {
  doc: ArchitectureDoc;
  rubric: Knowledge['judgement'];
  moves: readonly Move[];
  context: GroundingContext;
}

/** G1, G6 and G7 on each finding by itself: a wrong one is left out and never takes the others with it. */
function checkFindings({ findings }: ReviewFindings, subject: Subject): Checked {
  const { doc, rubric, moves, context } = subject;
  const known = new Set(doc.nodes.map((n) => n.id));
  const seen = new Set<string>();
  const kept: Kept[] = [];
  const issues: Issue[] = [];
  findings.forEach((finding, i) => {
    const wrong = (ruleId: 'G1' | 'G7', code: string, field: string, hint?: string): Issue => ({
      code,
      severity: 'error',
      ruleId,
      message: 'The finding was withheld',
      field: `/findings/${i}/${field}`,
      ...(hint === undefined ? {} : { hint }),
    });
    const problems: Issue[] = [];
    if (!rubric.some((r) => r.id === finding.item))
      problems.push(wrong('G1', 'unknown_item', 'item', rubric.map((r) => r.id).join(', ')));
    if (finding.nodeIds.length === 0 || finding.nodeIds.some((id) => !known.has(id)))
      problems.push(wrong('G1', 'unknown_component', 'nodeIds', [...known].join(', ')));
    // One finding is one note with its evidence, so it is held to the same rules as every other text.
    const { withheld } = ground(
      {
        claimIds: finding.claimIds,
        notes: [{ kind: 'consider', text: finding.rationale, factIds: finding.factIds }],
        prosCons: [],
      },
      context,
    );
    for (const { path, code } of withheld) {
      const field = path.startsWith('/claimIds')
        ? 'claimIds'
        : code === 'unbound_fact'
          ? 'factIds'
          : 'rationale';
      problems.push(wrong('G7', code, field));
    }
    if (problems.length > 0) {
      issues.push(...problems);
      return;
    }

    const nodeIds = [...new Set(finding.nodeIds)];
    const key = `${finding.item}:${[...nodeIds].sort().join()}`;
    if (seen.has(key)) return;
    seen.add(key);
    // A change that does not apply is dropped; what the finding says still stands.
    const { suggestedMoveId } = finding;
    const fix = moves.find(
      (m) =>
        m.moveId === suggestedMoveId && componentsOf(m, doc).every((id) => nodeIds.includes(id)),
    );
    if (suggestedMoveId !== undefined && !fix) {
      const possible = moves
        .filter((m) => componentsOf(m, doc).every((id) => nodeIds.includes(id)))
        .map((m) => m.moveId);
      issues.push({
        ...wrong('G1', 'move_not_allowed', 'suggestedMoveId', possible.join(', ') || 'none'),
        message: 'The suggested change does not apply to these components',
      });
    }
    // The components of the change come first, so "Fix" knows what it is about.
    const first = fix ? componentsOf(fix, doc) : [];
    kept.push({
      finding,
      nodeIds: [...first, ...nodeIds.filter((id) => !first.includes(id))],
      fix,
    });
  });
  return { kept, issues };
}

const RANK = { error: 0, warn: 1, info: 2 } as const;

/** The stored finding: checked words, their sources and the figures code reads. Confidence is not kept (A§10.9). */
function toFinding({ finding, nodeIds, fix }: Kept, input: RenderInput, origin: LlmOrigin) {
  const { item, severity, rationale, factIds, claimIds } = finding;
  const said = renderCited({ text: rationale, factIds }, input.facts) ?? [];
  const figures = renderAnswer(
    { accepted: { claimIds, notes: [], prosCons: [] }, withheld: [] },
    input,
    origin,
  );
  return {
    source: 'reviewer',
    item,
    severity,
    nodeIds,
    message: {
      ...figures,
      segments:
        figures.segments.length === 0
          ? said
          : [...said, { kind: 'text', text: ' ' }, ...figures.segments],
    },
    ...(fix ? { fixMoveId: fix.moveId } : {}),
  } satisfies ComputedFinding;
}

/** The gate's result for the answer that was used. */
function resultOf(ruleId: 'G1' | 'G7', { kept, issues }: Checked, repairs: number): PipelineEvent {
  const left = issues.filter((i) => i.ruleId === ruleId);
  const status =
    left.length > 0 ? (kept.length > 0 ? 'warn' : 'fail') : repairs > 0 ? 'repaired' : 'pass';
  return gate(ruleId, status, left);
}

/** The design under review with everything the reviewer may use, all of it from code and stored evidence. */
function subjectOf(
  job: JobContext,
  deps: PipelineDeps,
  baseline: NonNullable<JobContext['baseline']>,
  result: Awaited<ReturnType<PipelineDeps['engine']['getRun']>>['result'],
) {
  const { bundles } = deps;
  const { k } = deps.knowledge;
  const { doc } = baseline.input;
  const { policy } = job;
  // A draft brings its own requirement; a saved version has the project's.
  const spec = job.proposal?.proposedRequirement?.spec ?? job.requirement?.spec ?? null;
  const subset = knowledgeSubset(k);
  const retrieved = deps.knowledge.retrieve({
    task: 'review',
    traits: policy.traits,
    capabilities: policy.capabilities.map((c) => c.id),
    domain: spec?.domain ?? 'generic',
    scaleBand: 'M',
    variants: [...new Set(doc.nodes.flatMap(namesOf))].sort(),
    dimensions: [...FACT_DIMENSIONS],
    cardIds: [],
  });
  const bindings = bindFacts(
    retrieved.facts,
    [{ optionId: 'design', doc }],
    bundles.catalog,
    k.cards,
  );
  const bound = new Set(bindings.map((b) => b.factId));
  const facts = reviewFacts(retrieved.facts.filter((f) => bound.has(f.factId)));
  const given = new Set(facts.map((f) => f.factId));
  const runs = [{ runId: baseline.runId, result }];
  const issued = issueClaims(runs);
  const moves = legalMoves(baseline.input, [], bundles, policy);
  const input: RenderInput = {
    issued,
    runs,
    facts,
    names: Object.fromEntries(doc.nodes.map((n) => [n.id, n.label])),
  };
  const subject: Subject = {
    doc,
    rubric: k.judgement,
    moves,
    context: {
      issuedClaims: issued,
      bindings: bindings.filter((b) => given.has(b.factId)),
      requiredDimensions: [],
      allowList: allowList(
        bundles.catalog,
        doc.nodes.map((n) => n.id),
      ),
    },
  };
  const data = reviewData(
    spec,
    policy,
    doc,
    result,
    spec && coverage(spec, doc, result, subset, policy, bundles),
    checklist(doc, result, policy, subset, bundles),
    k.judgement,
    moves,
    claimCatalog(issued, spec?.summary ?? '', doc.nodes, result),
    facts,
  );
  return { subject, input, data, manifest: retrieved.manifest };
}

export const createReviewPipeline = (prompts: PromptLibrary): Pipeline =>
  async function* runReview(job, deps): AsyncGenerator<PipelineEvent, JobOutcome, void> {
    if (job.input.kind !== 'review') throw new Error('Not a review job');
    const done: JobOutcome = { status: 'succeeded', result: { type: 'findings', id: job.jobId } };
    // A retry after a crash finds the review its first attempt saved.
    if (job.checkpoint['review'] !== undefined) return done;
    if (!job.baseline) {
      return failed('E_VALIDATION', 'Only a saved design without errors can be reviewed.');
    }

    // 1 · The design as it was submitted, with its stored run and its own policy.
    yield stage('load', 'Reading the design and its checks', 1);
    const { result } = await deps.engine.getRun(job.baseline.runId);
    const { subject, input, data, manifest } = subjectOf(job, deps, job.baseline, result);

    // 2 · One question. What fails its checks goes back while the repairs last, then is left out.
    yield stage('review', 'Reviewing the design', 2);
    let usable: Checked | null = null;
    let last: Checked | null = null;
    const answer = await beforeWrapUp(
      ask(deps.llm, prompts, new RepairBudget(job.remaining.repairs), {
        task: 'review',
        schema: reviewFindingsSchema,
        projectId: job.projectId,
        data,
        manifest,
        check: (review) => {
          const checked = checkFindings(review, subject);
          last = checked;
          if (checked.issues.length === 0) return { ok: true, value: checked };
          if (checked.kept.length > 0) usable = checked;
          return { ok: false, issues: checked.issues };
        },
      }),
      job.signal,
    );
    const review: Checked | null = answer?.status === 'ok' ? answer.value : usable;
    if (!review) {
      // Nothing to show is not "no findings": the job says that the review did not happen.
      if (!answer) return failed('E_DEADLINE', 'The review ran out of time.');
      if (answer.status === 'stopped') return unavailable(answer, 'The review');
      if (last) {
        yield resultOf('G1', last, answer.repairs);
        yield resultOf('G7', last, answer.repairs);
        return failed('E_CLAIMS_WITHHELD', 'No finding of the review passed its checks.');
      }
      return failed('E_SCHEMA_INVALID', 'The review could not be read.');
    }

    // 3 · Advisory findings of the reviewed design. The store adds what was reviewed; the pipeline never names it.
    yield resultOf('G1', review, answer?.repairs ?? 0);
    yield resultOf('G7', review, answer?.repairs ?? 0);
    yield stage('save', 'Saving the findings', 3);
    const origin =
      answer?.origin ?? (job.tags.some((t) => t.startsWith('fixture:')) ? 'fixture' : 'live');
    const findings = review.kept
      .map((k) => toFinding(k, input, origin))
      .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
    await deps.store.saveFindings(findings);
    await deps.checkpoint.save('review', { findings: findings.length });
    yield { type: 'partial_result', data: { kind: 'findings', ref: job.jobId } };
    return done;
  };
