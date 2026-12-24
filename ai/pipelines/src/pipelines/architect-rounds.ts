import {
  type CandidateEvent,
  type EngineInput,
  type Fact,
  isMoveError,
  type Issue,
  type JobContext,
  type Move,
  type MovePlan,
  movePlanSchema,
  type PipelineDeps,
  type RetrievalManifest,
  type SearchLock,
  type SearchSpace,
  sha256Hex,
  type ValidResult,
} from '@systemcraft/domain';
import { eligibility } from '@systemcraft/knowledge';
import {
  inputHash,
  lockedPolicy,
  moveProblem,
  positionOf,
  sizingDiff,
} from '@systemcraft/optimizer';
import { z } from 'zod';
import { missesOf, moveKey, movesData, type Tried } from '../context/architect.js';
import type { PromptLibrary } from '../prompts.js';
import { ask, type Checked, type RepairBudget } from './repair.js';

// AID-02 step 4 (A§10.8): the model picks changes from a list code made; each idea is sized, run and stored like any
// other candidate. Nothing here can change the declared space or its proof.

export const MAX_ROUNDS = 3;

const triedSchema = z.object({
  changes: z.array(z.string()),
  outcome: z.enum([
    'better',
    'not_better',
    'misses_targets',
    'breaks_requirement',
    'no_price',
    'invalid',
  ]),
  because: z.array(z.string()),
});
const ideaSchema = z.object({
  runId: z.string(),
  inputHash: z.string(),
  costMicroUsd: z.number(),
  moveKeys: z.array(z.string()),
  inScope: z.boolean(),
});
/** The best design that meets every target and requirement, of those the model proposed. */
export type Idea = z.infer<typeof ideaSchema>;
const progressSchema = z.object({
  base: z.string(),
  rounds: z.number(),
  finished: z.boolean(),
  tried: z.array(triedSchema),
  best: ideaSchema.nullable(),
  /** The best idea the proof does not cover, kept apart from it. */
  outside: ideaSchema.nullable(),
});
export type RoundsProgress = z.infer<typeof progressSchema>;
const STEP = 'architect.rounds';

const LETTERS = 'abcdefghijklmnop';
/** The same idea of the same job keeps its row ID, so a retried attempt stores it once. */
const candidateId = (jobId: string, key: string): string =>
  `cnd_${[...sha256Hex(`${jobId} ${key}`).slice(0, 16)].map((c) => LETTERS[parseInt(c, 16)]).join('')}`;

export interface Baseline {
  input: EngineInput;
  runId: string;
  result: ValidResult;
}

export class ArchitectRounds {
  progress: RoundsProgress;
  /** Rounds this job may reach: the allowance left is this attempt's, on top of the rounds already done. */
  private readonly limit: number;
  private readonly seen = new Set<string>();

  constructor(
    private readonly job: JobContext,
    private readonly deps: PipelineDeps,
    private readonly prompts: PromptLibrary,
    private readonly budget: RepairBudget,
    private readonly baseline: Baseline,
    private readonly space: SearchSpace,
    private readonly locks: readonly SearchLock[],
    readonly legal: readonly Move[],
    private readonly evidence: { facts: readonly Fact[]; manifest: RetrievalManifest },
  ) {
    const saved = progressSchema.safeParse(job.checkpoint[STEP]);
    const base = baseline.result.inputHash;
    // A second attempt goes on after the rounds the first one completed: they are paid for.
    this.progress =
      saved.success && saved.data.base === base
        ? saved.data
        : { base, rounds: 0, finished: false, tried: [], best: null, outside: null };
    this.seen.add(base);
    this.limit = Math.min(MAX_ROUNDS, this.progress.rounds + job.remaining.llmCalls - 1);
  }

  private save() {
    return this.deps.checkpoint.save(STEP, this.progress);
  }

  /** Whether another model call may be made; one is kept for the explanation. */
  get open(): boolean {
    return (
      !this.progress.finished &&
      this.progress.rounds < this.limit &&
      this.legal.length > 0 &&
      !this.job.signal.aborted
    );
  }

  /** One proposal round. Ends the rounds when the model has no idea, gives no usable answer or does not improve. */
  async run(): Promise<void> {
    const { job, deps, baseline } = this;
    const { facts, manifest } = this.evidence;
    const answer = await ask(deps.llm, this.prompts, this.budget, {
      task: 'architect_moves',
      schema: movePlanSchema,
      projectId: job.projectId,
      data: movesData(
        baseline.input.doc,
        baseline.result,
        job.policy,
        deps.bundles,
        this.legal,
        [...this.locks],
        facts,
        this.progress.tried,
      ),
      manifest,
      check: (plan) => this.legalOf(plan),
    });
    const before = this.progress.best?.costMicroUsd ?? null;
    if (answer.status === 'ok') {
      const moves = answer.value;
      for (const move of moves) await this.evaluate([move], 'agent');
      // The changes of a round belong together, so the design with all of them is one more idea.
      if (moves.length > 1) await this.evaluate(moves, 'agent');
    }
    const now = this.progress.best?.costMicroUsd ?? null;
    const improved = now !== null && (before === null || now < before);
    this.progress = {
      ...this.progress,
      rounds: this.progress.rounds + 1,
      finished: answer.status !== 'ok' || answer.value.length === 0 || !improved,
    };
    await this.save();
  }

  /** Only changes of the list, each once. An answer with some usable changes is used without the others. */
  private legalOf(plan: MovePlan): Checked<Move[]> {
    const issues: Issue[] = [];
    const moves: Move[] = [];
    plan.moves.forEach((proposed, i) => {
      const to = proposed.params['target'];
      const known = this.legal.find(
        (m) =>
          m.moveId === proposed.moveId &&
          proposed.targetIds.length === 1 &&
          m.targetIds[0] === proposed.targetIds[0] &&
          (m.params['target'] === undefined
            ? Object.keys(proposed.params).length === 0
            : to?.kind === 'entity' && to.id === m.params['target']),
      );
      if (known) {
        if (!moves.includes(known)) moves.push(known);
        return;
      }
      issues.push({
        code: 'move_not_allowed',
        severity: 'error',
        ruleId: 'moves',
        message: 'Not a change of the allowed list',
        field: `/moves/${i}`,
        hint: this.legal.map(moveKey).join(', '),
      });
    });
    return moves.length === 0 && issues.length > 0
      ? { ok: false, issues }
      : { ok: true, value: moves };
  }

  /** Changes on the untouched baseline, sized for the targets, run by the engine and stored. */
  async evaluate(moves: readonly Move[], source: 'agent' | 'pinned'): Promise<Tried['outcome']> {
    const { job, deps, baseline } = this;
    const { bundles } = deps;
    const policy = lockedPolicy(job.policy, { locks: [...this.locks] });
    const changes = moves.map(moveKey);
    const note = (outcome: Tried['outcome'], because: string[] = []): Tried['outcome'] => {
      this.progress.tried.push({ changes, outcome, because });
      return outcome;
    };

    let { doc } = baseline.input;
    for (const move of moves) {
      // A change can rule out another one of the same round, so each is checked on the design it meets.
      const problem = moveProblem(doc, move, policy, bundles);
      const next = problem ? null : deps.optimizer.applyMove(doc, move);
      if (!next || isMoveError(next)) {
        return note('invalid', [problem?.ruleId ?? next?.code ?? 'E_MOVE_PRECONDITION']);
      }
      doc = next;
    }
    const sizing = await deps.optimizer.sizeAll(
      { ...baseline.input, doc },
      {
        regimes: [],
        feasibilityMode: doc.constraints.feasibilityMode,
        enforceBudget: true,
        locks: [...this.locks],
      },
      policy,
    );
    const { input } = sizing.best ?? sizing.asBuilt;
    const hash = inputHash(input, bundles);
    if (this.seen.has(hash)) return note('not_better', ['already tried']);
    this.seen.add(hash);
    const checked = await deps.engine.run(input);
    if (!checked.ok)
      return note(
        'invalid',
        checked.issues.slice(0, 5).map((i) => i.code),
      );

    const { result, runId, resultHash } = checked.run;
    const position = positionOf(baseline.input, this.space, moves, input.doc, job.policy, bundles);
    const report = eligibility(input.doc, result, policy, bundles);
    const cost = result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;
    const misses = missesOf(result);
    const failed = result.verdict.checks.find((c) => c.status === 'FAIL');
    const best = this.progress.best;
    const [outcome, decision, reasonCode]: [
      Tried['outcome'],
      CandidateEvent['decision'],
      CandidateEvent['reasonCode'],
    ] = !report.eligible
      ? ['breaks_requirement', 'rejected', 'BLOCKED_REQUIREMENT']
      : failed
        ? [
            'misses_targets',
            'rejected',
            failed.check === 'throughput'
              ? 'FAIL_THROUGHPUT'
              : failed.check === 'latency'
                ? 'FAIL_LATENCY'
                : 'FAIL_BUDGET',
          ]
        : cost === null
          ? ['no_price', 'unresolved', 'UNPRICED']
          : best === null || cost < best.costMicroUsd
            ? ['better', 'kept', 'FEASIBLE_BEST']
            : ['not_better', 'rejected', 'FEASIBLE_NOT_BEST'];
    await deps.store.saveCandidate({
      candidateId: candidateId(job.jobId, hash),
      source,
      ...(position ? { position } : {}),
      switchesOn: changes,
      sizing: sizingDiff(doc, input.doc, bundles),
      inputHash: hash,
      resultHash,
      decision,
      // Outside the declared space nothing is proved, whatever the engine says about it.
      reasonCode: position ? reasonCode : 'OUTSIDE_SCOPE',
      verdict: result.verdict.overall,
      ...(cost === null ? {} : { costMicroUsd: cost }),
    });
    if (outcome === 'better' && cost !== null) {
      const idea: Idea = {
        runId,
        inputHash: hash,
        costMicroUsd: cost,
        moveKeys: changes,
        inScope: position !== null,
      };
      this.progress.best = idea;
      if (!position) this.progress.outside = idea;
    }
    return note(outcome, [
      ...report.gaps.map((g) => g.capabilityId),
      ...report.violations.map((v) => v.ruleId),
      ...misses,
    ]);
  }
}
