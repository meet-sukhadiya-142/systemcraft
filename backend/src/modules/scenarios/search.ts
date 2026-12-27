import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { type Executor, schema, type Tx } from '@systemcraft/db';
import {
  AppError,
  type BasisRequest,
  type CandidateEvent,
  type Certificate,
  certificateSchema,
  type ComputedCandidate,
  type ContinuationRecord,
  type CoverageRecord,
  coverageRecordSchema,
  hashCanonical,
  type JobInput,
  jobInputSchema,
  type OptimizerPort,
  type PolicyContext,
  type ResumableSearch,
  type RunRef,
  type ScenarioBasis,
  type SearchResult,
  searchResultSchema,
  type SearchScope,
  searchScopeSchema,
  type SearchStream,
  type SearchSummary,
  type SpaceRequest,
} from '@systemcraft/domain';
import { versionsOf } from '@systemcraft/engine';
import { policyDigest } from '@systemcraft/knowledge';
import {
  applyMove,
  type Certification,
  declareSpace,
  interrupted,
  nextSlice,
  sizeAll,
  spaceDigest,
  startRecord,
} from '@systemcraft/optimizer';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  certify,
  type CertifyCall,
  type ChunkReply,
  search as searchTask,
  type SearchCall,
  type SearchChunk,
} from '#core/compute/tasks/search.js';
import type { ModuleContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import type { RunService } from '#modules/engine/index.js';
import { resolveBasis } from './basis.js';

const { candidateEvals, jobs, searchRecords } = schema;

// Module 12 §2.8–2.10 on the server (CONTRACTS §3.5, §5.12, §8): the optimiser port of a job, the stored scope, coverage
// and certificate records, and the staleness rules of "Continue search". A job searches one scope. Each chunk of rows
// is stored with its runs, its progress and its cost in one transaction, so a crash neither loses nor repeats a row.

const CERTIFY_TIMEOUT_MS = 5000;

/** The checkpoints of a search job. */
const STEP = { scope: 'search.scope', progress: 'search.progress', done: 'search.done' } as const;

const REASON: Readonly<Record<NonNullable<SearchSummary['stopReason']>, string>> = {
  deadline: 'The time limit was reached before every design was checked.',
  work_cap: 'The limit of evaluated designs was reached.',
  cancelled: 'The search was cancelled.',
  unpriced: 'Some designs that may meet the targets have no price in this snapshot.',
};

interface OwnedTx {
  tx: Tx;
  append(type: string, data: unknown): Promise<number | null>;
  /** Appends events of one type together. */
  appendAll(type: string, data: readonly unknown[]): Promise<void>;
}

/** What the search needs of the job that runs it. Every write goes through `own`. */
export interface SearchJob {
  jobId: string;
  projectId: string;
  baseVersionId: string | null;
  basisId: string | null;
  requirementRev: number | null;
  proposalId: string | null;
  policy: PolicyContext;
  /** The job a `continue` job resumes. */
  resumeOf: string | null;
  /** The job tells the user the least budget that works, so the search has to find it. */
  leastBudget: boolean;
  /** Evaluations the job may still use. */
  evaluations(): Promise<number>;
  /** Asks the search to wrap up: before the attempt deadline, or on cancel. */
  signal: AbortSignal;
  /** Ends the attempt: nothing can be stored any more. */
  hardSignal: AbortSignal;
  deadline: Date | null;
  own<T>(fn: (owned: OwnedTx) => Promise<T>): Promise<T>;
  loadCheckpoint(): Promise<Record<string, unknown>>;
  saveCheckpoint(tx: Tx, stepId: string, data: unknown): Promise<void>;
  /** False when they do not fit. */
  charge(tx: Tx, evaluations: number): Promise<boolean>;
}

interface Finished {
  result: SearchResult;
  summary: SearchSummary;
}

const searchRefSchema = z.looseObject({ search: searchResultSchema.optional() });

const stale = (what: string): AppError =>
  new AppError('E_PROOF_STALE', `Changed inputs require a new search: ${what}.`, {
    details: [{ field: '/input/resumeOf' }],
  });

/** Candidates in the order they were stored; it ends with the search and fails with it. */
function candidateQueue() {
  const items: CandidateEvent[] = [];
  let ended = false;
  let failure: unknown;
  let wake: (() => void) | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  return {
    push(events: readonly CandidateEvent[]) {
      items.push(...events);
      notify();
    },
    end(error?: unknown) {
      ended = true;
      failure = error;
      notify();
    },
    async *read(): AsyncGenerator<CandidateEvent, void, void> {
      for (;;) {
        const next = items.shift();
        if (next) yield next;
        else if (ended) {
          if (failure !== undefined) throw failure;
          return;
        } else await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
}

export function createSearchService(ctx: ModuleContext, runs: RunService) {
  const bundles = ctx.bundles.catalog.bundles;
  const knowledgeVersion = ctx.bundles.knowledge.knowledge.version;
  const { engine, catalog, pricingSnapshot, assumptions } = versionsOf(bundles);
  const versions = { engine, catalog, pricingSnapshot, assumptions, knowledge: knowledgeVersion };
  const buildSha = ctx.env.build.sha;

  const row = async (tx: Executor, kind: string, id: string, what: string) => {
    const [found] = await tx
      .select({ projectId: searchRecords.projectId, payload: searchRecords.payload })
      .from(searchRecords)
      .where(and(eq(searchRecords.id, id), eq(searchRecords.kind, kind)));
    if (!found) throw new AppError('E_NOT_FOUND', `No such ${what}.`);
    return found;
  };
  const read = {
    async scope(tx: Executor, id: string) {
      const { projectId, payload } = await row(tx, 'scope', id, 'search scope');
      return { projectId, record: searchScopeSchema.parse(payload) };
    },
    async coverage(tx: Executor, id: string) {
      const { projectId, payload } = await row(tx, 'coverage', id, 'coverage record');
      return { projectId, record: coverageRecordSchema.parse(payload) };
    },
    async certificate(tx: Executor, id: string) {
      const { projectId, payload } = await row(tx, 'certificate', id, 'certificate');
      return { projectId, record: certificateSchema.parse(payload) };
    },
  };

  /** The job and those it continues, newest first. */
  async function lineage(
    tx: Executor,
    jobId: string,
  ): Promise<{ jobId: string; input: JobInput }[]> {
    const chain: { jobId: string; input: JobInput }[] = [];
    let next: string | null = jobId;
    while (next !== null) {
      const [job] = await tx.select({ input: jobs.input }).from(jobs).where(eq(jobs.id, next));
      if (!job) break;
      const input = jobInputSchema.parse(job.input);
      chain.push({ jobId: next, input });
      next = input.kind === 'architect' && input.mode === 'continue' ? input.resumeOf : null;
    }
    return chain;
  }

  /** The search an INCOMPLETE job left, or why it cannot go on (CONTRACTS §5.8 `continue`). */
  async function resumable(
    tx: Executor,
    projectId: string,
    jobId: string,
  ): Promise<ResumableSearch> {
    const refused = (message: string) =>
      new AppError('E_VALIDATION', message, { details: [{ field: '/input/resumeOf' }] });
    const [job] = await tx
      .select({ resultRef: jobs.resultRef })
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.projectId, projectId),
          inArray(jobs.kind, ['architect', 'alternatives']),
        ),
      );
    const ref = searchRefSchema.safeParse(job?.resultRef);
    const found = ref.success ? ref.data.search : undefined;
    if (found?.status !== 'INCOMPLETE')
      throw refused('Only an incomplete search can be continued.');
    const { record: scope } = await read.scope(tx, found.scopeId);
    const { record: coverage } = await read.coverage(tx, found.coverageId);
    const { continuation } = coverage;
    if (!continuation || continuation.frontier.length === 0)
      throw refused('Every design of this search was checked, so continuing cannot settle it.');
    if (policyDigest(scope.policy) !== continuation.policyDigest) throw stale('the requirements');
    if (
      continuation.scopeId !== scope.scopeId ||
      spaceDigest(scope.space) !== continuation.spaceDigest
    )
      throw stale('the declared space');
    if (hashCanonical(continuation.versions) !== hashCanonical(versions))
      throw stale('the engine, catalogue, prices, assumptions or knowledge');
    if (scope.buildSha !== buildSha) throw stale('the release');
    const root = (await lineage(tx, jobId)).at(-1);
    return {
      scope,
      continuation,
      startedBy: root?.input.kind === 'architect' ? 'architect' : 'alternatives',
    };
  }

  const runIdOf = async (tx: Tx, projectId: string, inputHash: string | undefined) =>
    inputHash === undefined ? undefined : (await runs.find(tx, projectId, inputHash))?.runId;

  async function storeCoverage(
    tx: Tx,
    projectId: string,
    jobId: string,
    record: ContinuationRecord,
    complete: boolean,
  ): Promise<{ coverageId: string; incumbentRunId: string | undefined }> {
    const coverageId = newId('cov');
    const incumbentRunId = await runIdOf(tx, projectId, record.incumbent?.inputHash);
    const { scopeId, slice, counts } = record;
    const payload: CoverageRecord = {
      coverageId,
      scopeId,
      jobId,
      slice,
      counts,
      complete,
      continuation: complete ? null : record,
      incumbentRunId: incumbentRunId ?? null,
    };
    await tx
      .insert(searchRecords)
      .values({ id: coverageId, kind: 'coverage', projectId, jobId, scopeId, payload });
    return { coverageId, incumbentRunId };
  }

  async function storeIncomplete(
    tx: Tx,
    projectId: string,
    jobId: string,
    record: ContinuationRecord,
    reason: string,
  ): Promise<SearchResult> {
    const { coverageId, incumbentRunId } = await storeCoverage(tx, projectId, jobId, record, false);
    return {
      scopeId: record.scopeId,
      coverageId,
      status: 'INCOMPLETE',
      reason,
      ...(incumbentRunId ? { bestVerifiedRunId: incumbentRunId } : {}),
    };
  }

  /**
   * The search a job left when it was forced to end: its result if it had finished, otherwise its frontier stored as an
   * INCOMPLETE one. Null when the job had not searched anything yet.
   */
  async function salvage(
    tx: Tx,
    job: { id: string; projectId: string; checkpoint: unknown },
    reason: string,
  ): Promise<SearchResult | null> {
    const checkpoint = z.record(z.string(), z.unknown()).parse(job.checkpoint);
    const done = checkpoint[STEP.done] as Finished | undefined;
    if (done) return done.result;
    const progress = checkpoint[STEP.progress] as ContinuationRecord | undefined;
    return progress ? storeIncomplete(tx, job.projectId, job.id, progress, reason) : null;
  }

  /** Stores the rows of one chunk; an agent's earlier look at a position gives way to the enumerator's evidence. */
  async function storeRows(
    tx: Tx,
    job: SearchJob,
    scope: SearchScope,
    slice: number,
    chunk: SearchChunk,
  ): Promise<CandidateEvent[]> {
    const runIds = new Map<string, string>();
    for (const { input, result } of chunk.runs) {
      const { run } = await runs.store(tx, job.projectId, input, { result, durationMs: 0 });
      runIds.set(result.inputHash, run.runId);
    }
    const events = chunk.rows.map((c): CandidateEvent => ({ candidateId: newId('cnd'), ...c }));
    if (events.length === 0) return [];
    const stored = await tx
      .insert(candidateEvals)
      .values(
        events.map((c) => ({
          id: c.candidateId,
          jobId: job.jobId,
          source: c.source,
          baseVersionId: job.baseVersionId,
          baselineRunId: scope.baselineRunId,
          slice,
          branchId: c.position?.branchId ?? null,
          positionIndex: c.position?.index ?? null,
          moves: c.switchesOn,
          sizingPatch: c.sizing,
          inputHash: c.inputHash,
          resultHash: c.resultHash ?? null,
          runId: c.resultHash ? (runIds.get(c.inputHash) ?? null) : null,
          verdict: c.verdict ?? null,
          costMicroUsd: c.costMicroUsd === undefined ? null : BigInt(c.costMicroUsd),
          decision: c.decision,
          reasonCode: c.reasonCode,
          reason: c.evidence ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [candidateEvals.jobId, candidateEvals.branchId, candidateEvals.positionIndex],
        targetWhere: isNotNull(candidateEvals.positionIndex),
        set: {
          source: sql`excluded.source`,
          slice: sql`excluded.slice`,
          moves: sql`excluded.moves`,
          sizingPatch: sql`excluded.sizing_patch`,
          inputHash: sql`excluded.input_hash`,
          resultHash: sql`excluded.result_hash`,
          runId: sql`excluded.run_id`,
          verdict: sql`excluded.verdict`,
          costMicroUsd: sql`excluded.cost_micro_usd`,
          decision: sql`excluded.decision`,
          reasonCode: sql`excluded.reason_code`,
          reason: sql`excluded.reason`,
        },
      })
      .returning({
        id: candidateEvals.id,
        branchId: candidateEvals.branchId,
        index: candidateEvals.positionIndex,
      });
    const idAt = new Map(stored.map((s) => [`${s.branchId}:${s.index}`, s.id]));
    return events.map((c) => ({
      ...c,
      candidateId: idAt.get(`${c.position?.branchId}:${c.position?.index}`) ?? c.candidateId,
    }));
  }

  /** The stored rows of every slice, as G9 reads them. */
  async function rowsOf(tx: Tx, jobIds: string[]): Promise<ComputedCandidate[]> {
    const stored = await tx
      .select()
      .from(candidateEvals)
      .where(and(inArray(candidateEvals.jobId, jobIds), eq(candidateEvals.source, 'enumerator')));
    return stored.map((r) => ({
      source: 'enumerator',
      ...(r.branchId !== null && r.positionIndex !== null
        ? { position: { branchId: r.branchId, index: r.positionIndex } }
        : {}),
      switchesOn: r.moves as string[],
      sizing: r.sizingPatch as ComputedCandidate['sizing'],
      inputHash: r.inputHash,
      ...(r.resultHash === null ? {} : { resultHash: r.resultHash }),
      decision: r.decision as ComputedCandidate['decision'],
      reasonCode: r.reasonCode as ComputedCandidate['reasonCode'],
      ...(r.costMicroUsd === null ? {} : { costMicroUsd: Number(r.costMicroUsd) }),
    }));
  }

  async function runCertify(call: CertifyCall, signal: AbortSignal): Promise<Certification> {
    return ctx.compute
      ? ctx.compute.run('certify', call, { timeoutMs: CERTIFY_TIMEOUT_MS, signal })
      : certify(call);
  }

  /** G9 over the whole lineage, then the coverage record and, only when it certifies, the certificate. */
  async function conclude(
    job: SearchJob,
    scope: SearchScope,
    baseline: SearchCall['input'],
    summary: SearchSummary,
    record: ContinuationRecord,
  ): Promise<Finished> {
    const save = async (owned: OwnedTx, finished: Finished) => {
      await job.saveCheckpoint(owned.tx, STEP.done, finished);
      return finished;
    };
    if (summary.status === 'INCOMPLETE') {
      const reason = REASON[summary.stopReason ?? 'deadline'];
      return job.own(async (owned) =>
        save(owned, {
          result: await storeIncomplete(
            owned.tx,
            job.projectId,
            job.jobId,
            summary.continuation ?? record,
            reason,
          ),
          summary,
        }),
      );
    }
    const { status } = summary;
    const chain = await job.own(({ tx }) => lineage(tx, job.jobId));
    const jobIds = chain.map((c) => c.jobId);
    const rows = await job.own(({ tx }) => rowsOf(tx, jobIds));
    const covered = summary.certificate?.covered ?? [];
    const certification = await runCertify(
      {
        input: baseline,
        space: scope.space,
        policy: scope.policy,
        claim: {
          status,
          covered,
          rows,
          ...(summary.winner ? { winnerInputHash: summary.winner.inputHash } : {}),
        },
      },
      job.hardSignal,
    );
    return job.own(async (owned) => {
      const { tx, append } = owned;
      if (!certification.certified) {
        const reason = `The proof was refused: ${certification.reason}.`;
        await append('gate', {
          gate: 'G9',
          status: 'fail',
          details: [{ code: 'E_PROOF_REFUSED', message: reason }],
        });
        const result = await storeIncomplete(tx, job.projectId, job.jobId, record, reason);
        return save(owned, { result, summary: interrupted(record) });
      }
      const { coverageId } = await storeCoverage(tx, job.projectId, job.jobId, record, true);
      const earlier = await tx
        .select({ payload: searchRecords.payload })
        .from(searchRecords)
        .where(and(eq(searchRecords.kind, 'coverage'), inArray(searchRecords.jobId, jobIds)));
      const winnerRunId = await runIdOf(tx, job.projectId, certification.winner?.inputHash);
      const limiting = summary.limiting ?? [];
      const certificate: Certificate = {
        certificateId: newId('crt'),
        scopeId: scope.scopeId,
        status,
        slices: earlier
          .map(({ payload }) => coverageRecordSchema.parse(payload))
          .map(({ slice, jobId, coverageId: id }) => ({ slice, jobId, coverageId: id }))
          .sort((a, b) => a.slice - b.slice),
        covered,
        branches: certification.branches,
        ...(status === 'OPTIMAL' ? (winnerRunId ? { winnerRunId } : {}) : { limiting }),
      };
      await tx.insert(searchRecords).values({
        id: certificate.certificateId,
        kind: 'certificate',
        projectId: job.projectId,
        jobId: job.jobId,
        scopeId: scope.scopeId,
        payload: certificate,
      });
      await append('gate', { gate: 'G9', status: 'pass', details: [] });
      const refs = {
        scopeId: scope.scopeId,
        coverageId,
        certificateId: certificate.certificateId,
      };
      if (status === 'INFEASIBLE')
        return save(owned, { result: { ...refs, status, limiting }, summary });
      if (!winnerRunId) throw new AppError('E_INTERNAL', 'The winning design has no stored run.');
      return save(owned, { result: { ...refs, status, winnerRunId }, summary });
    });
  }

  async function runSearch(
    job: SearchJob,
    scope: SearchScope,
    resume: ContinuationRecord | undefined,
    publish: (events: readonly CandidateEvent[]) => void,
  ): Promise<Finished> {
    const checkpoint = await job.loadCheckpoint();
    const done = checkpoint[STEP.done] as Finished | undefined;
    if (done) return done;
    const baseline = await job.own(
      async ({ tx }) => (await runs.get(tx, scope.baselineRunId)).input,
    );
    const { space, policy } = scope;
    const allowed = Math.min(space.limits.maxEvaluations, await job.evaluations());
    // A retry goes on with its own record; "Continue search" opens the next slice; otherwise the first one starts.
    let record =
      (checkpoint[STEP.progress] as ContinuationRecord | undefined) ??
      (resume
        ? nextSlice(resume, allowed)
        : {
            ...startRecord(baseline, space, bundles, policy, versions),
            remaining: { evaluations: allowed },
          });
    const total = Object.values(record.counts).reduce((a, b) => a + b, 0);
    const stopReason = () => (job.signal.reason === 'cancelled' ? 'cancelled' : 'deadline');

    const channel = new MessageChannel();
    const { port1: here, port2: there } = channel;
    let failure: unknown;
    /** One at a time: the worker waits for the reply before it goes on. */
    const store = async (chunk: SearchChunk): Promise<ChunkReply> => {
      const events = await job.own(async ({ tx, append, appendAll }) => {
        const used = record.remaining.evaluations - chunk.record.remaining.evaluations;
        if (used > 0 && !(await job.charge(tx, used)))
          throw new AppError('E_INTERNAL', 'The search used more evaluations than it was given.');
        const stored = await storeRows(tx, job, scope, record.slice, chunk);
        await appendAll('candidate', stored);
        await append('progress', {
          done: total - chunk.record.counts.unexplored,
          total,
          unit: 'designs',
        });
        await job.saveCheckpoint(tx, STEP.progress, chunk.record);
        return stored;
      });
      record = chunk.record;
      publish(events);
      return { stop: job.signal.aborted ? stopReason() : null };
    };
    here.on('message', (chunk: SearchChunk) => {
      store(chunk).then(
        (answer) => here.postMessage(answer),
        (error: unknown) => {
          failure = error;
          here.close();
        },
      );
    });
    try {
      const call: SearchCall = {
        input: baseline,
        space,
        policy,
        record,
        leastBudget: job.leastBudget,
        port: there,
      };
      const summary = await runTask(call, there, job);
      if (failure) throw failure;
      return await conclude(job, scope, baseline, summary, record);
    } finally {
      here.close();
    }
  }

  async function runTask(
    call: SearchCall,
    port: MessagePort,
    job: SearchJob,
  ): Promise<SearchSummary> {
    if (!ctx.compute) return searchTask(call);
    const left = (job.deadline?.getTime() ?? Date.now() + 60_000) - Date.now();
    return ctx.compute.run('search', call, {
      timeoutMs: Math.max(1000, left),
      signal: job.hardSignal,
      transfer: [port],
    });
  }

  return {
    read,
    lineage,
    resumable,
    salvage,

    /** The content-addressed basis a job pins at submission. */
    basisOf: (
      tx: Executor,
      projectId: string,
      request: BasisRequest,
      requirementRev: number | null,
      field: string,
    ): Promise<ScenarioBasis> =>
      resolveBasis(
        tx,
        projectId,
        request,
        { requirementRev },
        { bundles, knowledgeVersion },
        field,
      ),

    /** The optimiser port of one job. */
    port: (job: SearchJob): OptimizerPort => ({
      sizeAll: async (input, target, policy = job.policy) =>
        sizeAll(input, target, bundles, policy),
      applyMove: (doc, move) => applyMove(doc, move),

      async declareScope(baseline: RunRef, request: SpaceRequest) {
        const known = (await job.loadCheckpoint())[STEP.scope];
        if (typeof known === 'string')
          return job.own(async ({ tx }) => (await read.scope(tx, known)).record);
        const { input } = await job.own(({ tx }) => runs.get(tx, baseline.runId));
        const space = {
          scopeId: newId('scp'),
          ...declareSpace(input, request, bundles, job.policy),
        };
        const scope: SearchScope = {
          scopeId: space.scopeId,
          basisId: job.basisId,
          baselineRunId: baseline.runId,
          requirementRev: job.requirementRev,
          space,
          spaceDigest: spaceDigest(space),
          policyDigest: policyDigest(job.policy),
          versions,
          createdAt: new Date().toISOString(),
          policy: job.policy,
          proposalId: job.proposalId,
          buildSha,
        };
        await job.own(async ({ tx }) => {
          await tx.insert(searchRecords).values({
            id: scope.scopeId,
            kind: 'scope',
            projectId: job.projectId,
            jobId: job.jobId,
            scopeId: scope.scopeId,
            payload: scope,
          });
          await job.saveCheckpoint(tx, STEP.scope, scope.scopeId);
        });
        return scope;
      },

      search(scope, resume): SearchStream {
        const queue = candidateQueue();
        const done = runSearch(job, scope, resume, queue.push);
        done.then(
          () => queue.end(),
          (error: unknown) => queue.end(error),
        );
        return { candidates: queue.read(), done };
      },

      async resumable() {
        const { resumeOf } = job;
        if (!resumeOf) throw new AppError('E_INTERNAL', 'The job does not continue a search.');
        return job.own(({ tx }) => resumable(tx, job.projectId, resumeOf));
      },
    }),
  };
}

export type SearchService = ReturnType<typeof createSearchService>;
