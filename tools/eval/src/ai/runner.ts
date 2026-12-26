import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AiEffort, Job, JobInput } from '@systemcraft/domain';
import { knowledgeSubset, loadDefaultKnowledge } from '@systemcraft/knowledge';
import type { EvalClient } from './client.js';
import type { EvalDb } from './db.js';
import type { CaseScore, ScoreContext } from './scoring.js';
import {
  callCounts,
  scoreAdvise,
  scoreArchitect,
  scoreB6,
  scoreDraft,
  scoreReview,
  succeeded,
} from './scoring.js';
import {
  b6Of,
  b8Of,
  type EvalCase,
  type EvalSpec,
  caseText,
  everydayOf,
  sampleOf,
  scoreKind,
} from './spec.js';

// Module 18 §2.5/§2.6 runner: a fresh project per case × effort × repeat (every run is uncached), a
// budget guard before every job, and one JSONL line per result written incrementally so a crash keeps
// finished cases.

export interface RunnerOptions {
  client: EvalClient;
  db: EvalDb;
  spec: EvalSpec;
  outDir: string;
  efforts: AiEffort[];
  cases: EvalCase[];
  repeat: number;
  capUsd: number;
  workspaceQuotaUsd: number;
  workspaceId: string;
  /** Per-kind wall-clock timeout (settings `jobs.<kind>.maxDurationSec` + margin), ms. */
  timeoutMs: Record<string, number>;
  dryRun?: boolean;
}

export type Outcome =
  | 'pass'
  | 'fail'
  | 'clarification_loop'
  | 'not_run_budget'
  | 'not_assessed_fixture'
  | 'dry_run'
  | 'error';

export interface CaseResult {
  caseId: string;
  kind: EvalCase['kind'];
  label?: 'b8' | 'b6' | 'everyday';
  scoreKind: string;
  effort: AiEffort;
  effortEffective: AiEffort | null;
  repeat: number;
  status: 'scored' | 'not_run' | 'not_assessed' | 'failed';
  outcome: Outcome;
  success: boolean | null;
  score: number | null;
  inputs: Record<string, unknown>;
  llmCostMicroUsd: number | null;
  eventCostMicroUsd: number | null;
  latencyMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  models: string[];
  repairCalls: number | null;
  truncatedCalls: number | null;
  llmCalls: number | null;
  traceId: string | null;
  jobId: string | null;
  /** Every job the case ran ([clarification job, final job] for a clarified draft). */
  jobIds?: string[];
  /** One entry per jobIds entry (null where the trace could not be read). */
  traceIds?: (string | null)[];
  projectId: string;
  error: string | null;
}

const blank = (c: EvalCase, effort: AiEffort, repeat: number, projectId: string): CaseResult => ({
  caseId: c.id,
  kind: c.kind,
  ...(c.label ? { label: c.label } : {}),
  scoreKind: scoreKind(c),
  effort,
  effortEffective: null,
  repeat,
  status: 'scored',
  outcome: 'error',
  success: null,
  score: null,
  inputs: {},
  llmCostMicroUsd: null,
  eventCostMicroUsd: null,
  latencyMs: null,
  tokensIn: null,
  tokensOut: null,
  models: [],
  repairCalls: null,
  truncatedCalls: null,
  llmCalls: null,
  traceId: null,
  jobId: null,
  projectId,
  error: null,
});

export interface RunSummary {
  results: CaseResult[];
  ledgerTotalMicroUsd: number | null;
  stoppedByBudget: boolean;
}

export async function runCases(options: RunnerOptions): Promise<RunSummary> {
  const { client, spec, outDir } = options;
  const knowledge = loadDefaultKnowledge();
  if (!knowledge.ok) throw new Error('the knowledge bundle is invalid');
  const subset = knowledgeSubset(knowledge.knowledge);

  mkdirSync(outDir, { recursive: true });
  const resultsPath = join(outDir, 'results.jsonl');
  const results: CaseResult[] = [];
  const record = (r: CaseResult) => {
    results.push(r);
    appendFileSync(resultsPath, `${JSON.stringify(r)}\n`);
  };

  for (const effort of options.efforts) {
    for (const testCase of options.cases) {
      for (let repeat = 1; repeat <= options.repeat; repeat += 1) {
        const tag = `${testCase.id}-${effort}-${repeat}`;
        const project = await client.createProject(`eval-${tag}`, sampleOf(testCase.project));
        const result = blank(testCase, effort, repeat, project.projectId);
        // Budget guard before every job: the deployment-wide ledger figures (BudgetSummary.spentMicroUsd /
        // reservedMicroUsd, not the workspace share) plus the kind's worst-case estimate. A case that does
        // not fit is not run — recorded not_run_budget — and the run continues; as real spend grows the
        // guard admits fewer cases. (The workspace quota is the hard guard; this is the planning one.)
        const estimate = spec.scoring.budget.estimateUsd[effort]![testCase.kind]!;
        const ledger = await client.budget();
        const committed = (ledger.spentMicroUsd + ledger.reservedMicroUsd) / 1_000_000;
        if (committed + estimate > options.capUsd) {
          result.status = 'not_run';
          result.outcome = 'not_run_budget';
          result.inputs['committedUsd'] = committed;
          result.inputs['estimateUsd'] = estimate;
          result.inputs['capUsd'] = options.capUsd;
          record(result);
          continue;
        }
        if (options.dryRun) {
          result.status = 'not_run';
          result.outcome = 'dry_run';
          result.inputs['estimateUsd'] = estimate;
          record(result);
          continue;
        }
        try {
          await runCase(
            options,
            testCase,
            effort,
            project.projectId,
            project.headVersionId,
            subset,
            result,
          );
        } catch (error) {
          result.status = 'failed';
          result.outcome = 'error';
          result.error = error instanceof Error ? error.message : String(error);
        }
        record(result);
      }
    }
  }
  const final = await client.budget();
  return {
    results,
    ledgerTotalMicroUsd: final.spentMicroUsd,
    stoppedByBudget: results.some((r) => r.outcome === 'not_run_budget'),
  };
}

type Subset = ReturnType<typeof knowledgeSubset>;

async function runCase(
  options: RunnerOptions,
  testCase: EvalCase,
  effort: AiEffort,
  projectId: string,
  headVersionId: string,
  subset: Subset,
  result: CaseResult,
): Promise<void> {
  const { client, db, spec } = options;
  // Only draft and advise submit text; review and architect start from the project's head version.
  const text =
    testCase.kind === 'draft' || testCase.kind === 'advise' ? caseText(spec, testCase) : null;
  const timeoutMs = options.timeoutMs[testCase.kind] ?? 180_000;
  const countsBefore = await db.projectCounts(projectId);
  const headVerdictBefore = await headVerdict(client, headVersionId);

  // The same submission each kind makes from the UI (OptimisePanel's default search: improve with no
  // space on the head version; a review of the head version; an advise question on the head basis).
  const input = buildInput(testCase, effort, text, headVersionId);
  const { jobId } = await client.submitJob({
    kind: testCase.kind,
    projectId,
    ...(testCase.kind === 'review' ? { versionId: headVersionId } : {}),
    idempotencyKey: `eval:${result.caseId}:${effort}:${result.repeat}:${Date.now()}`,
    input,
  });
  result.jobId = jobId;
  let job = await client.settleJob(jobId, timeoutMs);
  const firstCreatedAt = job.createdAt;

  // A draft's clarification is answered once with option 0 of every item, then resubmitted.
  let clarificationJob: Job | null = null;
  if (testCase.kind === 'draft' && job.result?.type === 'clarification') {
    clarificationJob = job;
    const clarification = job.result.clarification!;
    const answers = {
      clarificationId: clarification.clarificationId,
      sourceJobId: job.jobId,
      textHash: clarification.textHash,
      // Option 0 of every item; a `typed` option additionally needs a value inside its range.
      items: clarification.items.map((i) => {
        const option = i.options[0]!;
        return option.kind === 'typed'
          ? { itemId: i.itemId, optionIndex: 0, value: (option.min + option.max) / 2 }
          : { itemId: i.itemId, optionIndex: 0 };
      }),
    };
    const again = await client.submitJob({
      kind: 'draft',
      projectId,
      idempotencyKey: `eval:${result.caseId}:${effort}:${result.repeat}:answered:${Date.now()}`,
      input: { ...(input as Extract<JobInput, { kind: 'draft' }>), answers },
    });
    result.inputs['clarified'] = true;
    result.inputs['clarificationJobId'] = jobId;
    result.jobId = again.jobId;
    job = await client.settleJob(again.jobId, timeoutMs);
    if (job.result?.type === 'clarification') {
      result.status = 'failed';
      result.outcome = 'clarification_loop';
      result.success = false;
      result.error = 'A second clarification was asked after the first was answered';
      return;
    }
  }

  const events = await client.jobEvents(job.jobId);
  const counts = callCounts(events);
  // A clarified draft spent extract+topology on the clarification job too; cost, tokens and calls are
  // summed over BOTH jobs (scoring inputs still come from the final job's proposal). Latency runs from
  // the first submission to the final terminal state.
  const firstEvents =
    clarificationJob === null ? [] : await client.jobEvents(clarificationJob.jobId);
  const firstCounts = callCounts(firstEvents);
  // The spent repairs allowance counts every repair call — including a valid answer sent back for
  // must-have gaps, which the event-based count cannot see. It is preferred; events are the fallback.
  const [repairsUsed, firstRepairs] = await Promise.all([
    db.repairsUsed(job.jobId, job.kind),
    clarificationJob === null
      ? Promise.resolve(null)
      : db.repairsUsed(clarificationJob.jobId, clarificationJob.kind),
  ]);
  const jobIds = clarificationJob === null ? [job.jobId] : [clarificationJob.jobId, job.jobId];
  result.jobIds = jobIds;
  result.latencyMs = Date.parse(job.finishedAt ?? '') - Date.parse(firstCreatedAt);
  result.effortEffective = job.effort;
  result.llmCostMicroUsd = sumNullable([job.llmCostMicroUsd, clarificationJob?.llmCostMicroUsd]);
  result.eventCostMicroUsd = counts.eventCostMicroUsd + firstCounts.eventCostMicroUsd;
  result.tokensIn = counts.tokensIn + firstCounts.tokensIn;
  result.tokensOut = counts.tokensOut + firstCounts.tokensOut;
  result.models = [...new Set([...counts.models, ...firstCounts.models])];
  result.repairCalls =
    repairsUsed === null && firstRepairs === null
      ? counts.repairCalls + firstCounts.repairCalls
      : (repairsUsed ?? 0) + (firstRepairs ?? 0);
  result.inputs['repairSource'] =
    repairsUsed === null && firstRepairs === null ? 'events' : 'allowance';
  result.truncatedCalls = counts.truncatedCalls + firstCounts.truncatedCalls;
  result.llmCalls = counts.llmCalls + firstCounts.llmCalls;
  const repairsTotal =
    repairsUsed === null && firstRepairs === null ? null : (repairsUsed ?? 0) + (firstRepairs ?? 0);
  const traces = await client.projectTraces(projectId).catch(() => null);
  result.traceId = traces?.runs.find((r) => r.jobId === job.jobId)?.traceId ?? null;
  result.traceIds = jobIds.map((id) => traces?.runs.find((r) => r.jobId === id)?.traceId ?? null);

  // Fixture mode: a case no fixture answers is not assessed — never a pass or a fail (EVR-NFR-03).
  if (job.error?.code === 'E_FIXTURE_MISSING' || job.error?.code.startsWith('E_FIXTURE')) {
    result.status = 'not_assessed';
    result.outcome = 'not_assessed_fixture';
    result.error = job.error.message;
    return;
  }

  const ctx: ScoreContext = {
    job,
    events,
    repairs: repairsTotal,
    checklist: subset,
    counts: { before: countsBefore, after: await db.projectCounts(projectId) },
    headVerdict: { before: headVerdictBefore, after: await headVerdict(client, headVersionId) },
  };
  let scored: CaseScore;
  if (testCase.label === 'b6') {
    ctx.message = await assistantMessage(client, job);
    ctx.run = await proposalRun(client, db, job);
    scored = scoreB6(ctx, b6Of(spec, testCase));
  } else if (testCase.label === 'b8') {
    ctx.message = await assistantMessage(client, job);
    scored = scoreAdvise(ctx, b8Of(spec, testCase));
  } else if (testCase.label === 'everyday') {
    ctx.message = await assistantMessage(client, job);
    scored = scoreAdvise(ctx, everydayOf(testCase));
  } else if (testCase.kind === 'draft') {
    if (job.proposal) ctx.policy = await db.proposalPolicy(job.proposal.proposalId);
    if (job.result?.type === 'report')
      ctx.report = {
        withheldClaims: (await client.report(job.result.id)).narrative.withheldClaims,
      };
    ctx.run = await proposalRun(client, db, job);
    scored = scoreDraft(ctx);
  } else if (testCase.kind === 'review') {
    const found = await client.findings(projectId, { versionId: headVersionId });
    ctx.findings = found.findings.filter((f) => f.source === 'reviewer');
    scored = scoreReview(ctx);
  } else {
    // The search's best design: the certified winner, else the best verified one of an incomplete search.
    const search = job.search;
    const bestRunId =
      search?.status === 'OPTIMAL'
        ? search.winnerRunId
        : search?.status === 'INCOMPLETE'
          ? (search.bestVerifiedRunId ?? null)
          : null;
    ctx.run = bestRunId ? await client.engineRun(bestRunId).catch(() => null) : null;
    scored = scoreArchitect(ctx, testCase.expectedBestMonthlyUsd!);
  }

  result.status = 'scored';
  // A B6 case's own rule decides it (B6-3 may pass by ending without a proposal); its job only has
  // to end `succeeded` or `degraded`.
  result.success =
    testCase.label === 'b6'
      ? job.status === 'succeeded' || job.status === 'degraded'
      : succeeded(ctx);
  result.outcome = result.success ? 'pass' : 'fail';
  result.score = result.success ? scored.score : 0;
  result.inputs = { ...result.inputs, ...scored.inputs };
  if (!result.success) {
    result.error = job.error
      ? `${job.error.code}: ${job.error.message}`
      : 'job did not store its result';
  }
}

/** Cost sums: null wins (a null ledger total means "still unknown", so the sum is unknown too). */
const sumNullable = (values: (number | null | undefined)[]): number | null => {
  const present = values.filter((v) => v !== undefined);
  return present.some((v) => v === null) ? null : (present as number[]).reduce((a, b) => a + b, 0);
};

const buildInput = (
  testCase: EvalCase,
  effort: AiEffort,
  text: string | null,
  headVersionId: string,
): JobInput => {
  switch (testCase.kind) {
    case 'draft':
      return { kind: 'draft', requirement: text!, effort };
    case 'advise':
      return { kind: 'advise', question: text!, basis: { versionId: headVersionId }, effort };
    case 'review':
      return { kind: 'review', effort };
    case 'architect':
      return { kind: 'architect', mode: 'improve', basis: { versionId: headVersionId }, effort };
  }
};

/** The assistant message an advise job stored (its `plan` rides the loose fields, module 11). */
async function assistantMessage(client: EvalClient, job: Job) {
  if (job.result?.type !== 'advisor_message' || job.threadId === undefined) return null;
  const thread = await client.advisorThread(job.threadId);
  return thread.messages.find((m) => m.messageId === job.result!.id) ?? null;
}

/** The engine run a score needs: the job's baseline run. */
async function runOf(client: EvalClient, job: Job) {
  if (job.baselineRunId === null) return null;
  return client.engineRun(job.baselineRunId).catch(() => null);
}

/**
 * The engine run the stored proposal's checks used (`proposals.run_id` — the verdict B6-3 checks, and
 * a draft's real check run; not exposed by the API, so it comes from --db-url). Falls back to the job's
 * baseline run when the job stored no proposal.
 */
async function proposalRun(client: EvalClient, db: EvalDb, job: Job) {
  if (job.proposal !== null) {
    const runId = await db.proposalRunId(job.proposal.proposalId);
    if (runId !== null) return client.engineRun(runId).catch(() => null);
    return null;
  }
  return runOf(client, job);
}

/** The head version's engine verdict, for B6-4's "unchanged" check. */
async function headVerdict(client: EvalClient, versionId: string): Promise<string | null> {
  try {
    const version = await client.version(versionId);
    if (version.runId === null) return null;
    const run = await client.engineRun(version.runId);
    return run.result.verdict.overall;
  } catch {
    return null;
  }
}
