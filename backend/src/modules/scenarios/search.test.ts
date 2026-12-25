import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  type ArchitectureDoc,
  certificateSchema,
  type ContinuationRecord,
  coverageRecordSchema,
  createJobResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  type Job,
  jobSchema,
  type Pipeline,
  projectDetailSchema,
  projectTracesResponseSchema,
  type SearchResult,
  searchScopeSchema,
  type SpaceRequest,
  storedRunSchema,
  versionDetailSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import requirement from '@systemcraft/domain/fixtures/api/requirement.json' with { type: 'json' };
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createComputePool } from '#core/compute/pool.js';
import { dbTestApp, signUp } from '#core/testing.js';

// SCN-09 and SCN-13 on the server: the search port through the real worker pool, its stored records, retry and
// "Continue search", and Apply on a proved result. The Architect here is scripted; module 13 brings the real one.

const { budgetLedger, candidateEvals, jobEvents, jobs, searchRecords } = schema;
const I1 = i1 as ArchitectureDoc;

/** S-B1001 (A§9.8.1) with a dearer start, so its winner is a strict improvement. */
const pool = (): ArchitectureDoc => {
  const [client, app] = ['client', 'app'].map((id) => I1.nodes.find((n) => n.id === id)!);
  return {
    ...I1,
    nodes: [
      { ...client!, variant: 'client.web' },
      { ...app!, tier: 'compute.large', config: { replicas: 2 } },
    ],
    edges: [{ id: 'client__app', source: 'client', target: 'app', mode: 'sync', carries: 'both' }],
    workload: { ...I1.workload, readShare: 0 },
    constraints: { ...I1.constraints, maxLatencyMs: 25, monthlyBudgetUsd: 300 },
  } as ArchitectureDoc;
};

const proposed = { spec: requirement.spec, traits: requirement.traits };

/** A checked draft of the B10-01 pool, with its own requirement and policy. */
const drafting: Pipeline = async function* (job, deps) {
  const run = await deps.engine.run({ doc: pool() });
  if (!run.ok || !job.destinationHeadVersionId) return { status: 'failed', result: null };
  yield { type: 'stage', data: { stage: 'check', label: 'Checking', index: 1, total: 1 } };
  await deps.store.saveProposal({
    proposedVersionDoc: pool(),
    diffSummary: 'Drafted',
    versionOrigin: 'ai_draft',
    inputOrigins: { '/workload/rps': 'draft' },
    baseVersionId: job.baseVersionId,
    baselineRunId: null,
    destinationHeadVersionId: job.destinationHeadVersionId,
    basisId: null,
    proposedRequirement: proposed as never,
    checks: [{ gate: 'G2', status: 'pass' }],
    checkRunId: run.run.runId,
    policy: { ...job.policy, traits: ['draft_only'] },
  });
  return { status: 'succeeded', result: null };
};

/** Searches the requested space and reports it; `caps.value` is the allowance it has left, so it can stop early. */
const caps = { value: 256 };
let limit: (jobId: string) => Promise<void> = async () => undefined;
const architect: Pipeline = async function* (job, deps) {
  if (!job.baseline) return { status: 'failed', result: null };
  yield { type: 'stage', data: { stage: 'search', label: 'Searching', index: 1, total: 1 } };
  const { runId, result } = await deps.engine.getRun(job.baseline.runId);
  const request: SpaceRequest = 'space' in job.input && job.input.space ? job.input.space : {};
  const { inputHash, resultHash } = result;
  const scope = await deps.optimizer.declareScope(
    { runId, inputHash, resultHash, result },
    request,
  );
  await limit(job.jobId);
  const { result: search } = await deps.optimizer.search(scope).done;
  return {
    status: search.status === 'INCOMPLETE' ? 'degraded' : 'succeeded',
    result: { type: 'search', id: search.coverageId },
    search,
  };
};

const TERMINAL = ['succeeded', 'degraded', 'failed', 'blocked', 'cancelled'];

describe.skipIf(!testDatabaseUrl())('module 12 search jobs', () => {
  const compute = createComputePool(1);
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let cookie = '';
  let other = '';
  let keys = 0;

  const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, as = cookie) =>
    t.app.inject({ method, url, payload: payload as never, headers: { cookie: as } });
  const code = (r: { json: () => unknown }) => errorEnvelopeSchema.parse(r.json()).code;

  const newProject = async (doc?: ArchitectureDoc, as = cookie) => {
    const { project, version } = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Search', sample: 'I1' }, as)).json(),
    );
    if (!doc) return { projectId: project.projectId, versionId: version.versionId };
    const saved = await call('POST', `/api/projects/${project.projectId}/versions`, {
      parentId: version.versionId,
      clientRev: 1,
      doc,
      inputOrigins: {},
    });
    expect(saved.statusCode).toBe(201);
    return {
      projectId: project.projectId,
      versionId: saved.json<{ versionId: string }>().versionId,
    };
  };

  const submit = (projectId: string, input: { kind: string }, as = cookie) =>
    call(
      'POST',
      '/api/jobs',
      { kind: input.kind, projectId, idempotencyKey: `search-key-${(keys += 1)}`, input },
      as,
    );
  const settle = async (jobId: string, as = cookie): Promise<Job> => {
    for (let i = 0; i < 300; i += 1) {
      const job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`, undefined, as)).json());
      if (TERMINAL.includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`job ${jobId} did not finish`);
  };
  const run = async (projectId: string, input: { kind: string }, as = cookie): Promise<Job> => {
    const response = await submit(projectId, input, as);
    expect(response.statusCode, response.body).toBe(202);
    return settle(createJobResponseSchema.parse(response.json()).jobId, as);
  };
  const found = <S extends SearchResult['status']>(job: Job, status: S) => {
    expect(job.search?.status, JSON.stringify(job.error ?? job.search)).toBe(status);
    return job.search as Extract<SearchResult, { status: S }>;
  };
  const record = async (path: string) => (await call('GET', `/api/search/${path}`)).json();
  const costOf = async (runId: string) => {
    const { result } = storedRunSchema.parse(
      (await call('GET', `/api/engine/runs/${runId}`)).json(),
    );
    return result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;
  };

  /** An improve search of S-B1001 stopped after two of its four sizes. */
  const interruptedSearch = async (projectId: string, versionId: string) => {
    caps.value = 2;
    const job = await run(projectId, {
      kind: 'architect',
      mode: 'improve',
      basis: { versionId },
      space: { preset: 'b10_01' },
    } as never);
    caps.value = 256;
    return job;
  };
  const proceed = (projectId: string, resumeOf: string) =>
    ({ projectId, input: { kind: 'architect', mode: 'continue', resumeOf } }) as const;

  beforeAll(async () => {
    t = await dbTestApp({
      compute,
      jobs: {
        runner: true,
        pipelines: { draft: drafting, architect },
        // Nearly the whole attempt, so a slow machine still finishes the search.
        timings: { dispatchIntervalMs: 50, sweepIntervalMs: 500, deadlineMarginSec: 1 },
      },
    });
    limit = (jobId) =>
      t.asSystem(async (tx) => {
        await tx
          .update(jobs)
          .set({ remaining: { llmCalls: 0, repairs: 0, searchEvaluations: caps.value } })
          .where(eq(jobs.id, jobId));
      });
    ({ cookie } = await signUp(t.app));
    ({ cookie: other } = await signUp(t.app));
  }, 60_000);
  afterAll(async () => {
    await t?.close();
    await compute.destroy();
  });

  it('alternatives proves the cheapest design near I1, with its records and no budget entry', async () => {
    const { projectId, versionId } = await newProject();
    const job = await run(projectId, { kind: 'alternatives' });
    const search = found(job, 'OPTIMAL');
    expect(job).toMatchObject({
      status: 'succeeded',
      versionId,
      proposal: null,
      llmCostMicroUsd: 0,
      result: { type: 'search', id: search.coverageId },
    });
    expect(await costOf(job.baselineRunId!)).toBe(3_341_340_879);
    expect(await costOf(search.winnerRunId)).toBeLessThan(946_140_880);

    const scope = searchScopeSchema.parse(await record(`scopes/${search.scopeId}`));
    expect(scope).toMatchObject({ basisId: job.basisId, baselineRunId: job.baselineRunId });
    const coverage = coverageRecordSchema.parse(await record(`coverage/${search.coverageId}`));
    expect(coverage).toMatchObject({ complete: true, continuation: null, slice: 1 });
    const certificate = certificateSchema.parse(
      await record(`certificates/${search.certificateId}`),
    );
    expect(certificate).toMatchObject({ status: 'OPTIMAL', winnerRunId: search.winnerRunId });

    const { events, rows, ledger } = await t.asSystem(async (tx) => ({
      events: await tx
        .select({ type: jobEvents.type, payload: jobEvents.payload, seq: jobEvents.seq })
        .from(jobEvents)
        .where(eq(jobEvents.jobId, job.jobId))
        .orderBy(asc(jobEvents.seq)),
      rows: await tx.select().from(candidateEvals).where(eq(candidateEvals.jobId, job.jobId)),
      ledger: await tx.select().from(budgetLedger).where(eq(budgetLedger.jobId, job.jobId)),
    }));
    expect(ledger).toEqual([]);
    const ids = events
      .filter((e) => e.type === 'candidate')
      .map((e) => (e.payload as { candidateId: string }).candidateId);
    expect(new Set(ids)).toEqual(new Set(rows.map((r) => r.id)));
    expect(ids).toHaveLength(rows.length);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    const evaluated = rows.filter((r) => r.resultHash);
    expect(evaluated.every((r) => r.runId !== null)).toBe(true);
    const { runs } = projectTracesResponseSchema.parse(
      (await call('GET', `/api/projects/${projectId}/traces`)).json(),
    );
    expect(runs[0]?.engineRuns).toBe(evaluated.length);
    expect(events.filter((e) => e.type === 'gate').map((e) => e.payload)).toMatchObject([
      { gate: 'G9', status: 'pass' },
      { gate: 'G10', status: 'warn' },
    ]);
    for (const path of [
      `scopes/${search.scopeId}`,
      `coverage/${search.coverageId}`,
      `certificates/${search.certificateId}`,
    ])
      expect((await call('GET', `/api/search/${path}`, undefined, other)).statusCode).toBe(404);
    expect((await submit(projectId, { kind: 'alternatives' }, other)).statusCode).toBe(404);
  }, 60_000);

  it('B10-01 interrupted twice reaches the whole answer, and one certificate covers every slice', async () => {
    const { projectId, versionId } = await newProject(pool());
    const first = await interruptedSearch(projectId, versionId);
    const stopped = found(first, 'INCOMPLETE');
    expect(first.status).toBe('degraded');
    expect(first.proposal).toBeNull();
    expect(await costOf(stopped.bestVerifiedRunId!)).toBe(216_240_000);
    const left = coverageRecordSchema.parse(await record(`coverage/${stopped.coverageId}`));
    expect(left.continuation?.cursor).toEqual({ branchId: 'b', index: 2 });
    const none = await t.asSystem((tx) =>
      tx.select().from(searchRecords).where(eq(searchRecords.jobId, first.jobId)),
    );
    expect(none.map((r) => r.kind).sort()).toEqual(['coverage', 'scope']);

    const { input } = proceed(projectId, first.jobId);
    const second = await run(projectId, input);
    const search = found(second, 'OPTIMAL');
    expect(second).toMatchObject({
      status: 'succeeded',
      basis: { versionId },
      basisId: first.basisId,
      baselineRunId: first.baselineRunId,
      proposal: { state: 'checked', readyToApply: { versionOrigin: 'ai_architect' } },
    });
    expect(second.proposal?.readyToApply.diffSummary).toBe('Size app at 3 × compute.medium');
    expect(await costOf(search.winnerRunId)).toBe(216_240_000);
    const certificate = certificateSchema.parse(
      await record(`certificates/${search.certificateId}`),
    );
    expect(certificate.covered).toEqual([
      { branchId: 'b', from: 0, to: 2, slice: 1 },
      { branchId: 'b', from: 2, to: 4, slice: 2 },
    ]);
    expect(certificate.slices.map((s) => [s.slice, s.jobId])).toEqual([
      [1, first.jobId],
      [2, second.jobId],
    ]);

    // Another project cannot continue it.
    const elsewhere = await newProject();
    expect((await submit(elsewhere.projectId, input)).statusCode).toBe(422);

    // A finished search has nothing to continue, and an unfinished one can still be continued again.
    expect(code(await submit(projectId, proceed(projectId, second.jobId).input))).toBe(
      'E_VALIDATION',
    );
    found(await run(projectId, input), 'OPTIMAL');
  }, 60_000);

  it('a search from an unapplied draft keeps its policy, requirement and proposal', async () => {
    const { projectId } = await newProject();
    const draft = await run(projectId, { kind: 'draft', requirement: 'A pool' } as never);
    const { proposalId } = draft.proposal!;
    caps.value = 2;
    const first = await run(projectId, {
      kind: 'architect',
      mode: 'from_proposal',
      proposalId,
      space: { preset: 'b10_01' },
    } as never);
    caps.value = 256;
    const { scopeId } = found(first, 'INCOMPLETE');
    // The project gets its own requirement meanwhile; the search must not notice.
    const put = await call('PUT', `/api/projects/${projectId}/requirement`, {
      expectedRev: null,
      spec: requirement.spec,
      traits: requirement.traits,
      confirmed: true,
    });
    expect(put.statusCode).toBeLessThan(300);

    const second = await run(projectId, proceed(projectId, first.jobId).input);
    expect(found(second, 'OPTIMAL').scopeId).toBe(scopeId);
    const scope = searchScopeSchema.parse(await record(`scopes/${scopeId}`));
    expect(scope).toMatchObject({ proposalId, basisId: null, policy: { traits: ['draft_only'] } });
    expect(second.requirementRev).toBe(first.requirementRev);
    expect(second.proposal?.readyToApply).toMatchObject({
      proposedRequirement: proposed,
      inputOrigins: { '/workload/rps': 'draft' },
      destinationHeadVersionId: first.destinationHeadVersionId,
    });
    const [row] = await t.asSystem((tx) =>
      tx.select({ proposalId: jobs.proposalId }).from(jobs).where(eq(jobs.id, second.jobId)),
    );
    expect(row?.proposalId).toBe(proposalId);
  }, 60_000);

  it('a continue shows the effort its search was admitted with, not the workspace default', async () => {
    // `other`'s workspace: the suite's main user is already at its per-user job allowance.
    const { projectId, versionId } = await newProject(undefined, other);
    caps.value = 2;
    const first = await run(
      projectId,
      {
        kind: 'architect',
        mode: 'improve',
        basis: { versionId },
        space: { preset: 'b10_01' },
        effort: 'high',
      } as never,
      other,
    );
    caps.value = 256;
    expect(first.effort).toBe('high');
    const second = await run(projectId, proceed(projectId, first.jobId).input, other);
    expect(second.effort).toBe('high');
    const [row] = await t.asSystem((tx) =>
      tx.select({ config: jobs.config }).from(jobs).where(eq(jobs.id, second.jobId)),
    );
    expect((row?.config as Record<string, unknown>)['ai.effort']).toBe('high');
  }, 60_000);

  it.each([
    ['a new release', { buildSha: 'other' }],
    ['another knowledge version', null],
  ])(
    'refuses to continue after %s',
    async (_, scopePatch) => {
      const { projectId, versionId } = await newProject(pool());
      const first = await interruptedSearch(projectId, versionId);
      const { scopeId, coverageId } = found(first, 'INCOMPLETE');
      await t.asSystem(async (tx) => {
        const id = scopePatch ? scopeId : coverageId;
        const [stored] = await tx.select().from(searchRecords).where(eq(searchRecords.id, id));
        const payload = stored!.payload as { continuation?: { versions: Record<string, string> } };
        if (payload.continuation) payload.continuation.versions['knowledge'] = 'other';
        await tx
          .update(searchRecords)
          .set({ payload: { ...payload, ...scopePatch } })
          .where(eq(searchRecords.id, id));
      });
      const refused = await submit(projectId, proceed(projectId, first.jobId).input);
      expect(refused.statusCode).toBe(409);
      expect(code(refused)).toBe('E_PROOF_STALE');
    },
    60_000,
  );

  /** Puts a job back to where a crash after its first two sizes would leave it. */
  const crashed = async (jobId: string, state: Partial<typeof jobs.$inferInsert>) =>
    t.asSystem(async (tx) => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
      const checkpoint = { ...(job!.checkpoint as Record<string, unknown>) };
      delete checkpoint['search.done'];
      const progress = checkpoint['search.progress'] as ContinuationRecord;
      await tx
        .delete(searchRecords)
        .where(and(eq(searchRecords.jobId, jobId), eq(searchRecords.kind, 'coverage')));
      await tx
        .update(jobs)
        .set({
          checkpoint: {
            ...checkpoint,
            'search.progress': { ...progress, remaining: { evaluations: 2 } },
          },
          resultRef: null,
          error: null,
          finishedAt: null,
          dispatchedAt: null,
          ...state,
        })
        .where(eq(jobs.id, jobId));
    });

  it('a second attempt goes on in the same slice and stores or streams nothing twice', async () => {
    const { projectId, versionId } = await newProject(pool());
    const first = await interruptedSearch(projectId, versionId);
    const { scopeId } = found(first, 'INCOMPLETE');
    await crashed(first.jobId, { status: 'queued', attempt: 1 });
    const job = await settle(first.jobId);
    const search = found(job, 'OPTIMAL');
    expect(job.attempt).toBe(2);
    expect(search.scopeId).toBe(scopeId);
    const { covered } = certificateSchema.parse(
      await record(`certificates/${search.certificateId}`),
    );
    expect(covered).toEqual([{ branchId: 'b', from: 0, to: 4, slice: 1 }]);
    const { rows, events } = await t.asSystem(async (tx) => ({
      rows: await tx.select().from(candidateEvals).where(eq(candidateEvals.jobId, job.jobId)),
      events: await tx
        .select()
        .from(jobEvents)
        .where(and(eq(jobEvents.jobId, job.jobId), eq(jobEvents.type, 'candidate'))),
    }));
    expect(rows.map((r) => r.positionIndex).sort()).toEqual([0, 1, 2, 3]);
    expect(events).toHaveLength(4);
  }, 60_000);

  it('a search that is forced to end keeps its frontier, and can be continued', async () => {
    const { projectId, versionId } = await newProject(pool());
    const first = await interruptedSearch(projectId, versionId);
    const past = new Date(Date.now() - 1000);
    await crashed(first.jobId, {
      status: 'running',
      attempt: 2,
      leaseOwner: 'gone:1',
      leaseExpiresAt: past,
      attemptDeadline: new Date(Date.now() + 60_000),
    });
    const ended = await settle(first.jobId);
    expect(ended).toMatchObject({ status: 'degraded', error: { code: 'E_LEASE_EXPIRED' } });
    const search = found(ended, 'INCOMPLETE');
    expect(await costOf(search.bestVerifiedRunId!)).toBe(216_240_000);
    found(await run(projectId, proceed(projectId, first.jobId).input), 'OPTIMAL');
  }, 60_000);

  // Product cases 46–47 (A§10.8.1).
  const improve = (projectId: string, versionId: string, space: SpaceRequest) =>
    run(projectId, { kind: 'architect', mode: 'improve', basis: { versionId }, space } as never);

  it('improves I1 through its ingress only, and Apply and undo work on the proof', async () => {
    const { projectId, versionId } = await newProject();
    // One evaluation settles the original; the continuation proves the change.
    caps.value = 1;
    const first = await improve(projectId, versionId, { preset: 'i1_ingress' });
    caps.value = 256;
    const job = await run(projectId, proceed(projectId, first.jobId).input);
    const search = found(job, 'OPTIMAL');
    const winner = storedRunSchema.parse(
      (await call('GET', `/api/engine/runs/${search.winnerRunId}`)).json(),
    );
    expect(await costOf(job.baselineRunId!)).toBe(3_341_340_879);
    expect(winner.result.cost).toMatchObject({ totalMicroUsd: 946_140_879 });
    expect(winner.result.regimes['baseline']?.latency.e2eMs).toBeCloseTo(35.45, 2);
    expect(winner.result.regimes['baseline']?.nodes['db']?.rho).toBeCloseTo(0.8, 9);
    const { readyToApply } = job.proposal!;
    expect(readyToApply.diffSummary).toBe('Replace gw with an Application Load Balancer');
    const kept = I1.nodes.filter((n) => n.id !== 'gw' && n.id !== 'lb').map((n) => n.id);
    for (const id of kept)
      expect(readyToApply.proposedVersionDoc.nodes.find((n) => n.id === id)).toMatchObject({
        id,
        config: I1.nodes.find((n) => n.id === id)!.config,
      });

    const detail = projectDetailSchema.parse(
      (await call('GET', `/api/projects/${projectId}`)).json(),
    );
    const apply = (basis: unknown) =>
      call('POST', `/api/jobs/${job.jobId}/apply`, {
        expectedHeadVersionId: versionId,
        requirementRev: detail.requirement?.rev ?? null,
        dirty: false,
        basis,
      });
    // A proof holds at its own load only.
    const surged = await apply({ versionId, surge: { multiplier: 3, mode: 'sustained' } });
    expect(code(surged)).toBe('E_PROOF_STALE');
    const applied = await apply({ versionId });
    expect(applied.statusCode, applied.body).toBeLessThan(300);
    const next = applied.json<{ versionId: string; origin: string }>();
    expect(next.origin).toBe('ai_architect');
    const version = versionDetailSchema.parse(
      (await call('GET', `/api/versions/${next.versionId}`)).json(),
    );
    expect(version.doc.nodes.some((n) => n.variant === 'apiGateway.http')).toBe(false);
    const undone = await call('PUT', `/api/projects/${projectId}/head`, {
      versionId,
      expectedHeadVersionId: next.versionId,
    });
    expect(undone.statusCode).toBeLessThan(300);
  }, 60_000);

  it('a locked gateway, a changed head and an unfinished search offer nothing to apply', async () => {
    const { projectId, versionId } = await newProject();
    const locked = await improve(projectId, versionId, {
      preset: 'i1_ingress',
      locks: [{ nodeId: 'gw', what: 'variant' }],
    });
    expect(found(locked, 'INFEASIBLE').limiting).toMatchObject([
      { check: 'budget', actual: 3_341_340_879 },
    ]);
    expect(locked.proposal).toBeNull();

    caps.value = 1;
    const first = await improve(projectId, versionId, { preset: 'i1_ingress' });
    caps.value = 256;
    expect(first.proposal).toBeNull();
    const early = await call('POST', `/api/jobs/${first.jobId}/apply`, {
      expectedHeadVersionId: versionId,
      requirementRev: null,
      dirty: false,
    });
    expect(code(early)).toBe('E_JOB_STATE');

    const proved = await run(projectId, proceed(projectId, first.jobId).input);
    const edited = structuredClone(I1);
    edited.workload.rps = 900;
    const saved = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: versionId,
      clientRev: 2,
      doc: edited,
      inputOrigins: {},
    });
    expect(saved.statusCode).toBe(201);
    const late = await call('POST', `/api/jobs/${proved.jobId}/apply`, {
      expectedHeadVersionId: versionId,
      requirementRev: null,
      dirty: false,
      basis: { versionId },
    });
    expect(late.statusCode).toBe(409);
    expect(code(late)).toBe('E_PROOF_STALE');
  }, 60_000);

  it('starts from the design at the load it names, and refuses an invalid one', async () => {
    const { projectId, versionId } = await newProject();
    const job = await run(projectId, {
      kind: 'alternatives',
      basis: { versionId, surge: { multiplier: 3, mode: 'sustained' } },
    } as never);
    const baseline = storedRunSchema.parse(
      (await call('GET', `/api/engine/runs/${job.baselineRunId}`)).json(),
    );
    expect(baseline.input.scenario).toMatchObject({ kind: 'surge', multiplier: 3 });

    const broken = structuredClone(I1);
    broken.edges = broken.edges.filter((e) => e.source !== 'client');
    const invalid = await newProject(broken);
    const failed = await run(invalid.projectId, { kind: 'alternatives' });
    expect(failed).toMatchObject({ status: 'failed', error: { code: 'E_GRAPH_INVALID' } });
  }, 60_000);
});
