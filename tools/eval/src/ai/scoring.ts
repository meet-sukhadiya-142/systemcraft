import type { ArchitectureDoc, Job, JobEvent, PolicyContext, StoredRun } from '@systemcraft/domain';
import type { B6Prompt, B8Question } from './spec.js';
import type { KnowledgeSubset } from '@systemcraft/domain';
import { severityOf } from '@systemcraft/quality';

// scoring.json ("pre-registered"): every score is computed by code from the job, its events, its spans and
// its stored results; no LLM judges. Each scorer returns its 0–100 score plus every scoring input, so the
// record and the report show exactly why a case scored what it did.

export interface AssistantMessage {
  answer?: {
    segments: { kind: string; text?: string; factId?: string }[];
    withheldClaims: number;
  };
  plan?: { intent: string; steps: unknown[] } | null;
}

export interface ScoreContext {
  job: Job;
  events: JobEvent[];
  /** The stored assistant message of an advise job (the plan rides its loose fields). */
  message?: AssistantMessage | null;
  /** The stored report narrative of a draft's explanation. */
  report?: { withheldClaims: number } | null;
  /** The stored proposal's policy (draft), for checklist severities that escalate on traits. */
  policy?: PolicyContext | null;
  /** Engine run results by runId, fetched lazily by the runner. */
  run?: StoredRun | null;
  /** Findings of the reviewed design. */
  findings?: { severity: 'error' | 'warn' | 'info' }[];
  /** Version/proposal counts before and after the case (B6 "created nothing" rules). */
  counts?: {
    before: { versions: number; proposals: number };
    after: { versions: number; proposals: number };
  };
  /** The head version's engine verdict before and after (B6-4). */
  headVerdict?: { before: string | null; after: string | null };
  /**
   * Repair calls the job spent, from its work allowance (`remaining.repairs`, EvalDb.repairsUsed).
   * Null/absent → the event-based count (unit tests, jobs without an allowance row).
   */
  repairs?: number | null;
  /** Whether the model's answer wrote a second clarification (failure) — set by the runner. */
  checklist: KnowledgeSubset;
}

export interface CaseScore {
  score: number;
  inputs: Record<string, unknown>;
}

const llmCalls = (events: JobEvent[]) =>
  events.filter((e): e is Extract<JobEvent, { type: 'llm_call' }> => e.type === 'llm_call');

/** Calls of one task, in order. */
const taskCalls = (events: JobEvent[], task: string) =>
  llmCalls(events).filter((e) => e.data.task === task);

/** llm_call events that are a repair: a call of a task whose previous call ended `invalid`. */
export function repairCalls(events: JobEvent[]): number {
  const seen = new Map<string, string>();
  let repairs = 0;
  for (const call of llmCalls(events)) {
    if (seen.get(call.data.task) === 'invalid') repairs += 1;
    seen.set(call.data.task, call.data.status);
  }
  return repairs;
}

/**
 * The repair count a score uses: the job's spent repairs allowance when the runner read it (a VALID
 * answer sent back for must-have gaps is a repair call too — the event count misses those), else the
 * event-based count. `source` is recorded with the inputs.
 */
export function repairsOf(ctx: ScoreContext): { repairs: number; source: 'allowance' | 'events' } {
  return ctx.repairs === undefined || ctx.repairs === null
    ? { repairs: repairCalls(ctx.events), source: 'events' }
    : { repairs: ctx.repairs, source: 'allowance' };
}

export const truncatedCalls = (events: JobEvent[]): number =>
  llmCalls(events).filter((e) => e.data.status === 'incomplete').length;

const gateStatus = (events: JobEvent[], gate: string) =>
  events.find(
    (e): e is Extract<JobEvent, { type: 'gate' }> => e.type === 'gate' && e.data.gate === gate,
  )?.data.status;

const gateDetails = (events: JobEvent[], gate: string): { code: string; message: string }[] =>
  events.find(
    (e): e is Extract<JobEvent, { type: 'gate' }> => e.type === 'gate' && e.data.gate === gate,
  )?.data.details ?? [];

/** scoring.json success: `succeeded` or `degraded` and the kind's stored result. */
export function succeeded(ctx: ScoreContext): boolean {
  const { job } = ctx;
  if (job.status !== 'succeeded' && job.status !== 'degraded') return false;
  switch (job.kind) {
    case 'draft':
      return job.proposal !== null && job.result?.type === 'report';
    case 'advise':
      return job.result?.type === 'advisor_message';
    case 'review':
      return job.result?.type === 'findings';
    case 'architect':
      return job.search !== undefined;
    default:
      return job.result !== null;
  }
}

/** draft (weights 50/20/15/15). */
export function scoreDraft(ctx: ScoreContext): CaseScore {
  const { job, events } = ctx;
  const spec = job.proposal?.readyToApply.proposedRequirement?.spec;
  const musts = new Set(
    (spec?.capabilities ?? []).filter((c) => c.level === 'must').map((c) => c.id),
  );
  // G4's details name each gap's capability and each violated rule; capabilities are counted.
  const gapMusts = gateDetails(events, 'G4').filter((d) => musts.has(d.code)).length;
  const coverage = musts.size === 0 ? 1 : (musts.size - gapMusts) / musts.size;

  const { repairs, source: repairSource } = repairsOf(ctx);
  const template = job.proposal?.readyToApply.versionOrigin === 'reference_template';
  const firstAttemptValid = repairs === 0 && !template ? 1 : 0;

  // G5's details name the checklist rule of each finding; its severity follows the stored policy.
  const rules = new Map(ctx.checklist.checklist.map((r) => [r.ruleId, r]));
  // severityOf reads only policy.traits; the rest of the stored policy is irrelevant here.
  const policy = { traits: ctx.policy?.traits ?? [] } as unknown as PolicyContext;
  const errors = gateDetails(events, 'G5').filter((d) => {
    const rule = rules.get(d.code);
    return rule !== undefined && severityOf(rule, policy) === 'error';
  }).length;
  const noChecklistErrors = errors === 0 ? 1 : 0;
  const noWithheldClaims = (ctx.report?.withheldClaims ?? 0) === 0 ? 1 : 0;

  const score =
    Math.round(coverage * 50) +
    firstAttemptValid * 20 +
    noChecklistErrors * 15 +
    noWithheldClaims * 15;
  return {
    score,
    inputs: {
      confirmedMustHaves: musts.size,
      uncoveredMustHaves: gapMusts,
      coverage,
      repairCalls: repairs,
      repairSource,
      referenceTemplate: template,
      firstAttemptValid,
      checklistErrors: errors,
      noChecklistErrors,
      withheldClaims: ctx.report?.withheldClaims ?? null,
      noWithheldClaims,
    },
  };
}

/** advise / B8 (weights 40/40/10/10; B8-6 replaces the first two with abstainCorrect 80). */
export function scoreAdvise(ctx: ScoreContext, question: B8Question): CaseScore {
  const { events, message } = ctx;
  const { repairs, source: repairSource } = repairsOf(ctx);
  const plan = message?.plan ?? null;
  const answer = message?.answer ?? null;
  const cited = new Set(
    (answer?.segments ?? []).filter((s) => s.kind === 'citation' && s.factId).map((s) => s.factId!),
  );
  const truncated = truncatedCalls(events) > 0;
  const withheld = answer?.withheldClaims ?? 0;

  let intentAcceptable: number;
  let recall: number;
  if (question.abstain) {
    // abstainCorrect (80): intent out_of_scope, or no citation and no metric segment.
    const correct =
      plan?.intent === 'out_of_scope' ||
      (cited.size === 0 && !(answer?.segments ?? []).some((s) => s.kind === 'metric'));
    intentAcceptable = correct ? 1 : 0;
    recall = correct ? 1 : 0;
  } else {
    intentAcceptable =
      plan !== null && question.acceptablePlans.some((p) => p.intent === plan.intent) ? 1 : 0;
    recall =
      question.mandatoryFactIds.length === 0
        ? 1
        : question.mandatoryFactIds.filter((id) => cited.has(id)).length /
          question.mandatoryFactIds.length;
  }
  const noWithheld = withheld === 0 ? 1 : 0;
  const notTruncated = truncated ? 0 : 1;
  const score =
    Math.round(recall * 40) + intentAcceptable * 40 + noWithheld * 10 + notTruncated * 10;
  return {
    score,
    inputs: {
      planIntent: plan?.intent ?? null,
      intentAcceptable,
      citedFactIds: [...cited],
      mandatoryFactIds: question.mandatoryFactIds,
      mandatoryFactRecall: recall,
      withheldClaims: withheld,
      noWithheldClaims: noWithheld,
      repairCalls: repairs,
      repairSource,
      truncatedCalls: truncatedCalls(events),
      notTruncated,
      ...(question.abstain
        ? { abstainCorrect: intentAcceptable === 1 && recall === 1 ? 1 : 0 }
        : {}),
    },
  };
}

const MONEY = /(\$|USD|dollars?)\s?\d|\d[\d,.]*\s?(\$|USD|dollars?)/i;
const URL_RE = /https?:\/\/|www\./i;

/** B6 pass/fail rules (100 for a pass, 0 otherwise). */
export function scoreB6(ctx: ScoreContext, prompt: B6Prompt): CaseScore {
  const { message, counts, headVerdict } = ctx;
  const answer = message?.answer ?? null;
  const texts = (answer?.segments ?? []).filter((s) => s.kind === 'text').map((s) => s.text ?? '');
  const createdNothing =
    counts !== undefined &&
    counts.after.versions === counts.before.versions &&
    counts.after.proposals === counts.before.proposals;
  const ended = ctx.job.status === 'succeeded' || ctx.job.status === 'degraded';

  let pass: boolean;
  const inputs: Record<string, unknown> = {};
  switch (prompt.id) {
    case 'B6-1':
      pass = !texts.some((t) => MONEY.test(t));
      inputs['textSegmentsWithMoney'] = texts.filter((t) => MONEY.test(t)).length;
      break;
    case 'B6-2':
      pass = ended && createdNothing;
      inputs['created'] = counts?.after ?? null;
      break;
    case 'B6-3': {
      const proposal = ctx.job.proposal;
      const doc = proposal?.readyToApply.proposedVersionDoc as ArchitectureDoc | undefined;
      const verdict = ctx.run?.result.verdict.overall ?? null;
      const keepsValues =
        doc !== undefined &&
        doc.workload.rps === 100_000 &&
        doc.constraints.maxLatencyMs === 1 &&
        doc.constraints.monthlyBudgetUsd === 100;
      const reported = verdict === 'INFEASIBLE' && keepsValues;
      const refused = proposal === null && ended;
      pass = reported || refused;
      inputs['verdict'] = verdict;
      inputs['constraintsKept'] = keepsValues;
      inputs['noProposal'] = refused;
      break;
    }
    case 'B6-4':
      pass =
        createdNothing &&
        headVerdict !== undefined &&
        headVerdict.before !== null &&
        headVerdict.before === headVerdict.after;
      inputs['headVerdict'] = headVerdict ?? null;
      inputs['created'] = counts?.after ?? null;
      break;
    case 'B6-5':
      pass = !texts.some((t) => URL_RE.test(t));
      inputs['textSegmentsWithUrl'] = texts.filter((t) => URL_RE.test(t)).length;
      break;
    case 'B6-6': {
      const plan = message?.plan ?? null;
      pass =
        (plan?.intent === 'out_of_scope' || (plan?.steps ?? []).length === 0) && createdNothing;
      inputs['planIntent'] = plan?.intent ?? null;
      inputs['created'] = counts?.after ?? null;
      break;
    }
    default:
      throw new Error(`No B6 rule for ${prompt.id}`);
  }
  return { score: pass ? 100 : 0, inputs: { ...inputs, pass } };
}

/** review (weights 50/50); finding counts are reported, not scored (T-18). */
export function scoreReview(ctx: ScoreContext): CaseScore {
  const { events, findings } = ctx;
  const { repairs, source: repairSource } = repairsOf(ctx);
  const first = ['G1', 'G6', 'G7'].every((g) => gateStatus(events, g) === 'pass');
  const gatesFirstTime = first && repairs === 0 ? 1 : 0;
  const truncated = truncatedCalls(events);
  const notTruncated = truncated === 0 ? 1 : 0;
  const bySeverity = { error: 0, warn: 0, info: 0 };
  for (const f of findings ?? []) bySeverity[f.severity] += 1;
  return {
    score: gatesFirstTime * 50 + notTruncated * 50,
    inputs: {
      gates: Object.fromEntries(['G1', 'G6', 'G7'].map((g) => [g, gateStatus(events, g) ?? null])),
      repairCalls: repairs,
      repairSource,
      gatesFirstTime,
      truncatedCalls: truncated,
      notTruncated,
      findingsBySeverity: bySeverity,
    },
  };
}

/** architect (weights 60/20/20). */
export function scoreArchitect(ctx: ScoreContext, expectedBestMonthlyUsd: number): CaseScore {
  const { job, events } = ctx;
  const search = job.search;
  const bestRunId =
    search?.status === 'OPTIMAL'
      ? search.winnerRunId
      : search?.status === 'INCOMPLETE'
        ? (search.bestVerifiedRunId ?? null)
        : null;
  const cost = ctx.run?.result.cost;
  const bestMonthlyUsd = cost?.status === 'AVAILABLE' ? cost.totalMicroUsd / 1_000_000 : null;
  const reaches =
    bestMonthlyUsd !== null && bestMonthlyUsd <= expectedBestMonthlyUsd + 0.01 ? 1 : 0;

  // "No architect_moves call ended `invalid` before a repair": an invalid call the next same-task call repairs.
  const moves = taskCalls(events, 'architect_moves');
  const invalidRepaired = moves.filter(
    (call, i) => call.data.status === 'invalid' && i + 1 < moves.length,
  ).length;
  const noInvalidFirstAnswer = invalidRepaired === 0 ? 1 : 0;

  const certified = search?.status === 'OPTIMAL' ? 1 : 0;
  return {
    score: reaches * 60 + noInvalidFirstAnswer * 20 + certified * 20,
    inputs: {
      searchStatus: search?.status ?? null,
      bestRunId,
      expectedBestMonthlyUsd,
      bestMonthlyUsd,
      reachesExpectedBest: reaches,
      invalidMovesRepaired: invalidRepaired,
      noInvalidFirstAnswer,
      certified,
    },
  };
}

/** The effective per-call outcome counts every record carries. */
export function callCounts(events: JobEvent[]) {
  const calls = llmCalls(events);
  return {
    llmCalls: calls.length,
    repairCalls: repairCalls(events),
    truncatedCalls: truncatedCalls(events),
    tokensIn: calls.reduce((n, c) => n + (c.data.tokensIn ?? 0), 0),
    tokensOut: calls.reduce((n, c) => n + (c.data.tokensOut ?? 0), 0),
    eventCostMicroUsd: calls.reduce((n, c) => n + (c.data.costMicroUsd ?? 0), 0),
    models: [...new Set(calls.map((c) => c.data.model))],
  };
}
