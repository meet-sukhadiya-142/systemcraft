import {
  type ArchitectureDoc,
  type CandidateEvent,
  type ComputedOption,
  type GroundingContext,
  type IssuedClaim,
  type JobContext,
  type JobOutcome,
  type Move,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type RenderedAnswer,
  type RenderedSegment,
  type SearchResult,
  type SearchScope,
  type SearchSummary,
  type StoredRun,
} from '@systemcraft/domain';
import { FACT_DIMENSIONS } from '@systemcraft/knowledge';
import { inputAt, legalMoves, sizingDiff, winnerProposal } from '@systemcraft/optimizer';
import { allowList } from '@systemcraft/quality';
import { deltasBetween } from '@systemcraft/scenarios';
import { bindFacts, changedVariants } from '../claims/bindings.js';
import {
  changesText,
  EXPLANATION_UNAVAILABLE,
  renderBudgetObstacle,
  renderOutside,
  renderSearch,
  type SearchFinding,
} from '../claims/decision.js';
import { type ClaimRun, issueClaims } from '../claims/issue.js';
import { listOf, noteLists, sections } from '../claims/layout.js';
import { renderAnswer, type RenderInput, unstated } from '../claims/render.js';
import { answerData } from '../context/advise.js';
import { moveKey } from '../context/architect.js';
import type { PromptLibrary } from '../prompts.js';
import { ArchitectRounds, type Baseline, type Idea } from './architect-rounds.js';
import { askGrounded } from './grounded.js';
import { failed } from './outcomes.js';
import { RepairBudget } from './repair.js';
import { beforeWrapUp } from './wrap-up.js';
import { nameOf, namesOf } from '../proposal/palette.js';

// AID-02 (module 13 §2.4, A§10.8): the enumerator searches a declared space while the model proposes changes. The search
// alone proves the result; the model's ideas are checked by the same engine and never extend the proof. `continue` is
// module 12's pipeline and makes no model call.

const STEPS = 3;
const MAX_CLAIMS = 60;
const MAX_FACTS = 80;

const stage = (name: string, label: string, index: number): PipelineEvent => ({
  type: 'stage',
  data: { stage: name, label, index, total: STEPS },
});

const outcomeOf = (search: SearchResult, reportId: string, complete: boolean): JobOutcome => ({
  status: search.status === 'INCOMPLETE' || !complete ? 'degraded' : 'succeeded',
  result: { type: 'report', id: reportId },
  search,
  ...(search.status === 'INCOMPLETE'
    ? { error: { code: 'E_DEADLINE', message: search.reason } }
    : {}),
});

export const createArchitectPipeline = (prompts: PromptLibrary): Pipeline =>
  async function* runArchitect(job, deps): AsyncGenerator<PipelineEvent, JobOutcome, void> {
    if (job.input.kind !== 'architect' || job.input.mode === 'continue') {
      throw new Error('Not an Architect job of this pipeline');
    }
    if (!job.baseline) return failed('E_VALIDATION', 'The Architect has no design to start from.');

    // 1, 2 · The pinned baseline and policy, and the space declared from them.
    yield stage('search', 'Searching for a cheaper design that meets the targets', 1);
    const { runId, result, input } = await deps.engine.getRun(job.baseline.runId);
    const baseline: Baseline = { input, runId, result };
    const request = job.input.space ?? {};
    const { inputHash, resultHash } = result;
    const scope = await deps.optimizer.declareScope(
      { runId, inputHash, resultHash, result },
      request,
    );

    // 3 · The search runs on its own from here; whatever the model does, it finishes.
    const stream = deps.optimizer.search(scope);
    const search = { ended: false };
    const done = stream.done.finally(() => (search.ended = true));
    done.catch(() => undefined);
    void drain(stream.candidates).catch(() => undefined);

    // 4 · Proposals from the list of legal changes, until there is nothing left to gain.
    const locks = request.locks ?? [];
    const legal = legalMoves(input, locks, deps.bundles, job.policy);
    const budget = new RepairBudget(job.remaining.repairs);
    const rounds = new ArchitectRounds(
      job,
      deps,
      prompts,
      budget,
      baseline,
      scope.space,
      locks,
      legal,
      evidenceFor(job, deps, input.doc, legal),
    );
    const pinned = 'pinnedMove' in job.input ? job.input.pinnedMove : undefined;
    if (pinned && rounds.progress.rounds === 0) {
      const wanted = legal.find(
        (m) => m.moveId === pinned.moveId && m.targetIds.join() === pinned.targetIds.join(),
      );
      if (wanted) await rounds.evaluate([wanted], 'pinned');
      else {
        yield {
          type: 'gate',
          data: {
            gate: 'G4',
            status: 'warn',
            details: [
              {
                code: 'E_MOVE_BLOCKED',
                message: 'The requested change does not apply to this design or is not allowed',
              },
            ],
          },
        };
      }
    }
    while (rounds.open && !search.ended) {
      yield stage('propose', 'The AI is proposing changes', 2);
      await rounds.run();
    }

    // 5, 6 · Only the finished search decides; its winner is proposed when it strictly improves on the baseline.
    const { result: found, summary } = await done;
    const winner =
      found.status === 'OPTIMAL'
        ? await deps.engine.getRun(found.winnerRunId)
        : found.status === 'INCOMPLETE' && found.bestVerifiedRunId
          ? await deps.engine.getRun(found.bestVerifiedRunId)
          : null;
    const proposal = winner
      ? winnerProposal(
          job,
          scope,
          summary,
          result,
          { runId: winner.runId, doc: winner.input.doc },
          deps.bundles,
        )
      : null;
    if (proposal) {
      const proposalId = await deps.store.saveProposal(proposal);
      yield { type: 'partial_result', data: { kind: 'proposal', ref: proposalId } };
    }

    yield stage('explain', 'Explaining the result', 3);
    const saved = job.checkpoint['architect.report'];
    const known =
      typeof saved === 'object' && saved !== null && 'id' in saved && 'complete' in saved
        ? { reportId: String(saved.id), complete: saved.complete === true }
        : null;
    const told =
      known ??
      (await explain(job, deps, prompts, budget, {
        baseline,
        scope,
        summary,
        found,
        winner,
        improved: proposal !== null,
        outside: rounds.progress.outside,
        legal,
      }));
    if (!known) {
      await deps.checkpoint.save('architect.report', {
        id: told.reportId,
        complete: told.complete,
      });
    }
    yield {
      type: 'gate',
      data: { gate: 'G7', status: told.complete ? 'pass' : 'degraded', details: [] },
    };
    yield { type: 'partial_result', data: { kind: 'claims', ref: told.reportId } };
    return outcomeOf(found, told.reportId, told.complete);
  };

/** The port stores and streams each candidate itself; its queue only has to be emptied. */
async function drain(candidates: AsyncIterable<CandidateEvent>): Promise<void> {
  const reader = candidates[Symbol.asyncIterator]();
  while (!(await reader.next()).done);
}

function evidenceFor(
  job: JobContext,
  deps: PipelineDeps,
  doc: ArchitectureDoc,
  legal: readonly Move[],
) {
  const targets = legal.flatMap((m) =>
    typeof m.params['target'] === 'string'
      ? [m.params['target']]
      : m.moveId === 'apigw_to_alb'
        ? ['loadBalancer.alb']
        : m.moveId === 'make_async_via_queue'
          ? ['queue.sqs']
          : [],
  );
  const retrieved = deps.knowledge.retrieve({
    task: 'architect_moves',
    traits: job.policy.traits,
    capabilities: job.policy.capabilities.map((c) => c.id),
    domain: job.requirement?.spec.domain ?? 'generic',
    scaleBand: 'M',
    variants: [...new Set([...doc.nodes.flatMap(namesOf), ...targets])].sort(),
    dimensions: [...FACT_DIMENSIONS],
    cardIds: [],
  });
  return { facts: retrieved.facts.slice(0, MAX_FACTS), manifest: retrieved.manifest };
}

const optionOf = (optionKey: string, label: string, run: StoredRun): ComputedOption => ({
  optionKey,
  kind: 'saved_version',
  label,
  input: run.input,
  inputHash: run.result.inputHash,
  result: run.result,
  patch: null,
  notes: [],
});

async function explain(
  job: JobContext,
  deps: PipelineDeps,
  prompts: PromptLibrary,
  budget: RepairBudget,
  found: {
    baseline: Baseline;
    scope: SearchScope;
    summary: SearchSummary;
    found: SearchResult;
    winner: StoredRun | null;
    improved: boolean;
    outside: Idea | null;
    legal: readonly Move[];
  },
): Promise<{ reportId: string; complete: boolean }> {
  const { baseline, scope, summary, winner, improved, legal } = found;
  const { bundles } = deps;
  const original: StoredRun = { ...baseline, durationMs: 0 };
  const changed = winner !== null && winner.result.inputHash !== baseline.result.inputHash;
  const runs: ClaimRun[] = [
    { optionId: 'original', runId: baseline.runId, result: baseline.result },
    ...(changed ? [{ optionId: 'proposed', runId: winner.runId, result: winner.result }] : []),
  ];
  const deltas = changed
    ? deltasBetween(
        optionOf('original', 'This design', original),
        optionOf('proposed', 'Proposed design', winner),
      ).map(({ operands, ...delta }) => ({
        ...delta,
        operands: operands.map(({ optionKey, pointer }) => ({
          runId: optionKey === 'original' ? baseline.runId : winner.runId,
          pointer,
        })),
      }))
    : [];
  const issued = issueClaims(runs, { scenarioSetId: scope.scopeId, deltas });
  const docs = [
    { optionId: 'original', doc: baseline.input.doc },
    ...(changed ? [{ optionId: 'proposed', doc: winner.input.doc }] : []),
  ];
  const cheapest = await cheapestOf(job, deps, found);
  if (cheapest) runs.push(cheapest.run);
  const names: Record<string, string> = {
    cheapest: 'The cheapest design that meets the other targets',
    ...Object.fromEntries(docs.flatMap((d) => d.doc.nodes.map((n) => [n.id, n.label]))),
    original: 'This design',
    proposed: found.found.status === 'INCOMPLETE' ? 'Best design so far' : 'Proposed design',
  };
  const input: RenderInput = {
    issued: [...issued, ...(cheapest?.issued ?? [])],
    runs,
    facts: [],
    names,
  };
  const obstacle = improved ? [] : renderBudgetObstacle(baseline.result, legal, input);
  const said = renderSearch(findingOf(deps, found, issued, cheapest), input);
  const figures = spaced([said.figures, obstacle]);
  const lead = spaced([said.lead, figures]);

  // An idea outside the space is worth a line only when it beats what the search can offer.
  const { outside } = found;
  const offered =
    winner?.result.cost.status === 'AVAILABLE' ? winner.result.cost.totalMicroUsd : null;
  const extra: RenderedSegment[] = [];
  if (outside && (offered === null || outside.costMicroUsd < offered)) {
    const run = await deps.engine.getRun(outside.runId);
    const own = issueClaims([{ runId: run.runId, result: run.result }]).map((c) => ({
      ...c,
      claimId: `o${c.claimId}`,
    }));
    const moves = legal.filter((m) => outside.moveKeys.includes(moveKey(m)));
    extra.push(
      ...renderOutside(
        changesText(moves, [], baseline.input.doc),
        own
          .filter((c) => c.subject === 'design' && c.metric === 'monthlyCost')
          .map((c) => c.claimId),
        { issued: own, runs: [{ runId: run.runId, result: run.result }], facts: [], names },
      ),
    );
  }

  const variants = changedVariants(docs.map((d) => d.doc));
  const retrieved = deps.knowledge.retrieve({
    task: 'architect_explain',
    traits: job.policy.traits,
    capabilities: job.policy.capabilities.map((c) => c.id),
    domain: job.requirement?.spec.domain ?? 'generic',
    scaleBand: 'M',
    variants:
      variants.length > 0
        ? variants
        : [...new Set(baseline.input.doc.nodes.flatMap(namesOf))].sort(),
    dimensions: variants.length > 0 ? [...FACT_DIMENSIONS] : ['costModel', 'limits'],
    cardIds: [],
  });
  const bindings = bindFacts(retrieved.facts, docs, bundles.catalog, deps.knowledge.k.cards);
  const bound = new Set(bindings.map((b) => b.factId));
  const facts = retrieved.facts.filter((f) => bound.has(f.factId)).slice(0, MAX_FACTS);
  const touched = new Set(
    changed ? sizingDiff(baseline.input.doc, winner.input.doc, bundles).map((s) => s.nodeId) : [],
  );
  const claims = [...issued]
    .sort((a, b) => rankOf(a, touched) - rankOf(b, touched))
    .slice(0, MAX_CLAIMS);
  const context: GroundingContext = {
    issuedClaims: claims,
    bindings,
    requiredDimensions: [],
    allowList: allowList(
      bundles.catalog,
      docs.flatMap((d) => d.doc.nodes.map((n) => n.id)),
    ),
  };
  const stated = (segments: readonly RenderedSegment[]) =>
    segments.map((s) => (s.kind === 'text' ? s.text : '[figure]')).join('');
  const answer = job.signal.aborted
    ? null
    : await beforeWrapUp(
        askGrounded(deps.llm, prompts, budget, {
          task: 'architect_explain',
          projectId: job.projectId,
          data: answerData(
            'Why is this the result, and what has to be considered?',
            [
              {
                about: improved ? 'This design and the proposed one' : 'This design',
                stated: stated(lead),
                options: docs.map(({ optionId }) => ({
                  optionId,
                  label: names[optionId] ?? optionId,
                  findings: [],
                })),
                claims,
              },
            ],
            // With its variant, so a note is about the gateway that is there and not about gateways in general.
            [...new Map(docs.flatMap((d) => d.doc.nodes.map((n) => [n.id, n])))].map(
              ([id, node]) => ({ id, label: node.label, variant: nameOf(node) }),
            ),
            facts,
          ),
          manifest: retrieved.manifest,
          context,
        }).catch(() => null),
        job.signal,
      );
  const grounded = answer?.grounded ?? null;
  const origin: RenderedAnswer['origin'] =
    answer?.origin ?? (job.tags.some((t) => t.startsWith('fixture:')) ? 'fixture' : 'live');
  const chosen = renderAnswer(
    {
      accepted: {
        claimIds: grounded ? unstated(grounded.accepted.claimIds, input, lead) : [],
        prosCons: [],
        notes: [],
      },
      withheld: grounded?.withheld ?? [],
    },
    { ...input, facts },
    origin,
  );
  const notes = noteLists(grounded?.accepted.notes ?? [], facts, {
    explain: 'Why',
    consider: 'Check before you apply it',
  });
  const explanation: RenderedAnswer = {
    ...chosen,
    withheldClaims: chosen.withheldClaims + notes.dropped,
    segments: sections([
      said.lead,
      listOf('What the numbers show', spaced([figures, chosen.segments])),
      extra,
      grounded ? notes.segments : [{ kind: 'text', text: EXPLANATION_UNAVAILABLE }],
    ]),
  };
  const reportId = await deps.store.saveReport({
    scenarioSetId: 'none',
    question: 'What is the cheapest design that meets every target?',
    narrative: explanation,
    status: grounded ? 'complete' : 'degraded',
    versions: { ...scope.versions, scopeId: scope.scopeId, search: summary.status },
  });
  return { reportId, complete: grounded !== null };
}

/** Parts after each other, with a space between them. */
const spaced = (parts: readonly (readonly RenderedSegment[])[]): RenderedSegment[] =>
  parts
    .filter((part) => part.length > 0)
    .flatMap((part, i): RenderedSegment[] =>
      i === 0 ? [...part] : [{ kind: 'text', text: ' ' }, ...part],
    );

interface Cheapest {
  run: ClaimRun;
  issued: IssuedClaim[];
  changes: string;
}

/** The cheapest design that misses only the budget, run and stored so that its cost has a source. */
async function cheapestOf(
  job: JobContext,
  deps: PipelineDeps,
  {
    baseline,
    scope,
    summary,
    found,
  }: Pick<Parameters<typeof explain>[4], 'baseline' | 'scope' | 'summary' | 'found'>,
): Promise<Cheapest | null> {
  const position = found.status === 'INFEASIBLE' ? summary.withoutBudget?.position : undefined;
  const input =
    position && inputAt(baseline.input, scope.space, position, job.policy, deps.bundles);
  if (!position || !input) return null;
  const checked = await deps.engine.run(input);
  if (!checked.ok) return null;
  const { runId, result } = checked.run;
  const run: ClaimRun = { optionId: 'cheapest', runId, result };
  return {
    run,
    issued: issueClaims([run])
      .filter((c) => c.subject === 'design' && c.comparator === 'violates' && c.metric === 'budget')
      .map((c) => ({ ...c, claimId: `b${c.claimId}` })),
    changes: changesAt(deps, baseline, scope, position.branchId, input.doc),
  };
}

/** What a design of the space changes, by component name. */
function changesAt(
  deps: PipelineDeps,
  baseline: Baseline,
  scope: SearchScope,
  branchId: string,
  doc: ArchitectureDoc,
): string {
  const moves = scope.space.switches.filter((_, i) => branchId[i + 1] === '1').map((s) => s.move);
  let moved = baseline.input.doc;
  for (const move of moves) {
    const next = deps.optimizer.applyMove(moved, move);
    if ('nodes' in next) moved = next;
  }
  const resized = sizingDiff(moved, doc, deps.bundles).map((s) => s.nodeId);
  return changesText(moves, resized, merged(baseline.input.doc, doc));
}

/** What the design and its changed parts say comes first. */
const rankOf = (claim: IssuedClaim, touched: ReadonlySet<string>): number =>
  claim.operand.kind === 'delta'
    ? 0
    : claim.subject === 'design'
      ? 1
      : touched.has(claim.subject)
        ? 2
        : 3;

function findingOf(
  deps: PipelineDeps,
  { baseline, scope, summary, found, winner, improved }: Parameters<typeof explain>[4],
  issued: readonly IssuedClaim[],
  cheapest: Cheapest | null,
): SearchFinding {
  if (found.status === 'INFEASIBLE') {
    return {
      status: 'infeasible',
      limiting: found.limiting,
      cheapest:
        cheapest && cheapest.issued.length > 0
          ? { claimIds: cheapest.issued.map((c) => c.claimId), changes: cheapest.changes }
          : null,
    };
  }
  const ids = (keep: (claim: IssuedClaim) => boolean) => issued.filter(keep).map((c) => c.claimId);
  const figures = {
    saving: ids((c) => c.operand.kind === 'delta' && c.metric === 'monthlyCost'),
    // What the saving costs in speed and room to grow belongs beside it.
    compared: ids((c) => c.operand.kind === 'delta' && c.metric !== 'monthlyCost'),
    proposed: ids((c) => c.optionId === 'proposed' && c.comparator === 'meets'),
  };
  if (found.status === 'INCOMPLETE') {
    return { status: 'incomplete', reason: found.reason, found: winner !== null, ...figures };
  }
  if (improved && winner && summary.winner) {
    const { branchId } = summary.winner.position;
    return {
      status: 'improved',
      changes: changesAt(deps, baseline, scope, branchId, winner.input.doc),
      ...figures,
    };
  }
  if (baseline.result.cost.status !== 'AVAILABLE') return { status: 'unpriced' };
  return { status: 'unchanged', met: baseline.result.verdict.overall === 'FEASIBLE' };
}

/** Both designs' components and connections, so a removed gateway and an added queue both have a name. */
const merged = (
  a: ArchitectureDoc,
  b: ArchitectureDoc,
): Pick<ArchitectureDoc, 'nodes' | 'edges'> => ({
  nodes: [...a.nodes, ...b.nodes.filter((n) => !a.nodes.some((x) => x.id === n.id))],
  edges: [...a.edges, ...b.edges.filter((e) => !a.edges.some((x) => x.id === e.id))],
});
