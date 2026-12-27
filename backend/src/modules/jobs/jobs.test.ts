import { schema, withTenant } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  type ArchitectureDoc,
  budgetSummarySchema,
  createJobResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  jobSchema,
  metaSchema,
  type Pipeline,
  projectDetailSchema,
  projectTracesResponseSchema,
  promptRecordResponseSchema,
  recordingSchema,
  traceResponseSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import requirement from '@systemcraft/domain/fixtures/api/requirement.json' with { type: 'json' };
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { FixtureSource } from '#core/http/context.js';
import { dbTestApp, signUp } from '#core/testing.js';
import { createDispatcher, dispatchKey } from './dispatcher.js';
import { jobsOf } from './index.js';
import { StaleAttempt, withOwnership } from './ownership.js';
import { pgBossQueue } from './queue.js';
import { claim } from './runner.js';
import { bootReclaim, createSweeper } from './sweeper.js';
import { createLedger, openLedger } from './tracing/ledger.js';
import { traceIdOf } from './tracing/span.js';

// Module 08 against a real PostgreSQL and pg-boss: the scripted 10-event job of JOB-02 (contract check 6),
// the outbox, fencing and revocation, boot reclaim, cancel, the ledger rules, prompt isolation, replay and
// apply. The app runs as the non-superuser test role, so row-level security applies throughout.

const { budgetLedger, jobEvents, jobs, workspaces, replayRecordings, projects } = schema;
const I1 = i1 as ArchitectureDoc;
const TERMINAL = ['succeeded', 'degraded', 'failed', 'blocked', 'cancelled'];

const reviewOutput = z.strictObject({ summary: z.string() });

/** The scripted review of JOB-02: ten events, one fixture LLM call and one engine run. */
const scripted: Pipeline = async function* (job, deps) {
  yield { type: 'stage', data: { stage: 'load', label: 'Loading the design', index: 1, total: 3 } };
  yield { type: 'progress', data: { done: 1, total: 3, unit: 'steps' } };
  const answer = await deps.llm.call({
    task: 'review',
    schema: reviewOutput,
    projectId: job.projectId,
    contextHash: 'scripted',
    promptVersion: 'review@v1',
    messages: [
      {
        role: 'system',
        content: 'Review the design. Key sk-abcdefghijklmnopqrstuvwxyz must be hidden.',
      },
      { role: 'user', content: 'Review the checkout design.' },
    ],
  });
  yield {
    type: 'gate',
    data: { gate: 'G1', status: answer.status === 'ok' ? 'pass' : 'fail', details: [] },
  };
  yield {
    type: 'stage',
    data: { stage: 'check', label: 'Checking the result', index: 2, total: 3 },
  };
  const run = await deps.engine.run({ doc: I1 });
  if (!run.ok) return { status: 'failed', result: null };
  yield { type: 'progress', data: { done: 2, total: 3, unit: 'steps' } };
  yield {
    type: 'stage',
    data: { stage: 'render', label: 'Writing the answer', index: 3, total: 3 },
  };
  const reportId = await deps.store.saveReport({
    scenarioSetId: 'none',
    question: 'Review the checkout design.',
    narrative: { segments: [], withheldClaims: 0, origin: 'fixture' },
    status: 'complete',
    versions: {},
  });
  return { status: 'succeeded', result: { type: 'report', id: reportId } };
};

/** A draft that proposes the I1 document, for apply. */
const drafting: Pipeline = async function* (job, deps) {
  const run = await deps.engine.run({ doc: I1 });
  if (!run.ok || !job.destinationHeadVersionId) return { status: 'failed', result: null };
  const proposalId = await deps.store.saveProposal({
    proposedVersionDoc: I1,
    diffSummary: 'Drafted from the requirement',
    versionOrigin: 'ai_draft',
    inputOrigins: { '/workload/rps': 'user', '/workload/payloadKB': 'assumed' },
    baseVersionId: job.baseVersionId,
    baselineRunId: null,
    destinationHeadVersionId: job.destinationHeadVersionId,
    basisId: null,
    checks: [{ gate: 'G1', status: 'pass' }],
    checkRunId: run.run.runId,
    policy: job.policy,
  });
  yield { type: 'partial_result', data: { kind: 'proposal', ref: proposalId } };
  return { status: 'succeeded', result: null };
};

/** A search that runs until asked to wrap up, then keeps its partial result (JOB-FR-06). */
const searching: Pipeline = async function* (job) {
  let slices = 0;
  while (!job.signal.aborted && slices < 200) {
    slices += 1;
    yield { type: 'progress', data: { done: slices, total: null, unit: 'slices' } };
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return {
    status: 'degraded',
    result: null,
    error: {
      code: 'E_DEADLINE',
      message: `Stopped after ${slices} slices at the deadline margin.`,
    },
  };
};

const GIVES_UP = 'What happens when I stop you?';

/**
 * Keeps yielding progress until cancelled (or 10 s pass). Asked `GIVES_UP`, it waits as in a model call, and reports a
 * deadline once it is stopped.
 */
const slow: Pipeline = async function* (job) {
  if (job.input.kind === 'advise' && job.input.question === GIVES_UP) {
    yield { type: 'progress', data: { done: 1, total: null, unit: 'ticks' } };
    for (let i = 0; i < 100 && !job.signal.aborted; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    return {
      status: 'failed',
      result: null,
      error: { code: 'E_DEADLINE', message: 'The answer ran out of time.' },
    };
  }
  for (let i = 0; i < 100 && !job.signal.aborted; i++) {
    yield { type: 'progress', data: { done: i, total: null, unit: 'ticks' } };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { status: 'succeeded', result: null };
};

/** One synthetic fixture record (module 09 GD-8 format) answering the scripted review. */
const fixtures: FixtureSource = {
  index: async () => ({ 'review:default': 'scripted' }),
  read: async (task, scenario) =>
    task === 'review' && scenario === 'scripted'
      ? {
          description: 'Scripted review for the module 08 suite.',
          match: { task: 'review', scenarioId: 'scripted', promptVersion: 'review@v1' },
          status: 'ok',
          response: { summary: 'Looks fine.' },
          usage: null,
        }
      : undefined,
};

describe.skipIf(!testDatabaseUrl())('jobs, events and tracing (module 08)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let cookie: string;
  let other: string;

  beforeAll(async () => {
    t = await dbTestApp({
      jobs: {
        runner: true,
        pipelines: { review: scripted, draft: drafting, advise: slow, alternatives: searching },
        fixtures,
        timings: {
          // Alternatives have a 10 s attempt deadline: the wrap-up signal fires after about 1 s.
          deadlineMarginSec: 9,
          // A job in a model call notices a cancel when it renews its lease.
          leaseRenewSec: 1,
          dispatchIntervalMs: 100,
          sweepIntervalMs: 60_000,
          heartbeatMs: 300,
          traceFlushMs: 50,
        },
      },
    });
    app = t.app;
    ({ cookie } = await signUp(app));
    ({ cookie: other } = await signUp(app));
  }, 60_000);
  afterAll(async () => t?.close());

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH',
    url: string,
    payload?: unknown,
    headers: Record<string, string> = {},
    as = cookie,
  ) => app.inject({ method, url, payload: payload as never, headers: { cookie: as, ...headers } });

  const newProject = async (name: string, as = cookie) => {
    const created = await call('POST', '/api/projects', { name, sample: 'I1' }, {}, as);
    expect(created.statusCode).toBe(201);
    return createProjectResponseSchema.parse(created.json()).project;
  };

  const submit = async (body: Record<string, unknown>, as = cookie) => {
    const response = await call('POST', '/api/jobs', body, {}, as);
    return response;
  };

  const settle = async (jobId: string, as = cookie) => {
    for (let i = 0; i < 200; i++) {
      const job = jobSchema.parse(
        (await call('GET', `/api/jobs/${jobId}`, undefined, {}, as)).json(),
      );
      if (TERMINAL.includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`job ${jobId} did not finish`);
  };

  const sse = (jobId: string, lastEventId?: number) =>
    call(
      'GET',
      `/api/jobs/${jobId}/events`,
      undefined,
      lastEventId === undefined ? {} : { 'last-event-id': String(lastEventId) },
    );

  const frames = (body: string) =>
    body
      .split('\n\n')
      .filter((frame) => frame.startsWith('id: '))
      .map((frame) => {
        const [id, event, data] = frame.split('\n');
        return {
          seq: Number(id!.slice(4)),
          type: event!.slice(7),
          data: JSON.parse(data!.slice(6)),
        };
      });

  let reviewJob: string;
  let projectId: string;
  let headVersionId: string;

  it('JOB-02 · the scripted review runs end to end with ten events and fixture AI', async () => {
    const project = await newProject('Checkout');
    projectId = project.projectId;
    headVersionId = project.headVersionId!;
    const response = await submit({
      kind: 'review',
      projectId,
      versionId: headVersionId,
      idempotencyKey: 'review-key-1',
      input: { kind: 'review' },
    });
    expect(response.statusCode).toBe(202);
    reviewJob = createJobResponseSchema.parse(response.json()).jobId;
    const job = await settle(reviewJob);
    expect(job).toMatchObject({
      status: 'succeeded',
      origin: 'fixture',
      llmCostMicroUsd: 0,
      tags: ['fixture:scripted'],
      result: { type: 'report' },
      stage: 'render',
      progress: { done: 2, total: 3 },
    });
    const stream = await sse(reviewJob);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(frames(stream.body).map((f) => `${f.seq}:${f.type}`)).toEqual([
      '1:stage',
      '2:progress',
      '3:llm_call',
      '4:gate',
      '5:stage',
      '6:engine_run',
      '7:progress',
      '8:stage',
      '9:result',
      '10:done',
    ]);
    const report = await call('GET', `/api/reports/${job.result!.id}`);
    expect(report.statusCode).toBe(200);
  });

  it('CONTRACTS §5.2 · /readyz reports the job runner once it has subscribed', async () => {
    const ready = await app.inject({ method: 'GET', url: '/readyz' });
    expect(ready.json()).toMatchObject({ status: 'ready', checks: { jobRunner: 'ok' } });
  });

  it('contract check 6 · Last-Event-ID 4 yields events 5–10 once; after the final ID it closes at once', async () => {
    const resumed = frames((await sse(reviewJob, 4)).body);
    expect(resumed.map((f) => f.seq)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(resumed.at(-1)).toMatchObject({ type: 'done', data: { status: 'succeeded' } });
    const after = await sse(reviewJob, 10);
    expect(after.statusCode).toBe(200);
    expect(frames(after.body)).toEqual([]);
    const query = frames((await call('GET', `/api/jobs/${reviewJob}/events?lastEventId=8`)).body);
    expect(query.map((f) => f.seq)).toEqual([9, 10]);
  });

  it('JOB-03 · every span is recorded, the fixture call has one ledger row at zero, budget is zero', async () => {
    await jobsOf(app)!.core.spans.flush();
    const trace = traceResponseSchema.parse(
      (await call('GET', `/api/traces/${traceIdOf(reviewJob)}`)).json(),
    );
    const kinds = trace.spans.map((s) => s.kind).sort();
    expect(kinds).toEqual(['engine', 'job', 'llm']);
    const llm = trace.spans.find((s) => s.kind === 'llm')!;
    expect(llm.llm).toMatchObject({
      origin: 'fixture',
      costMicroUsd: 0,
      promptVersion: 'review@v1',
    });
    expect(llm.llm?.ledgerId).toMatch(/^led_/);
    const rows = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.jobId, reviewJob)),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'settled',
      costMicroUsd: 0n,
      model: 'fixture',
      attempt: 1,
    });
    const budget = budgetSummarySchema.parse((await call('GET', '/api/budget')).json());
    expect(budget).toMatchObject({ spentMicroUsd: 0, reservedMicroUsd: 0, state: 'ok' });
    const runs = projectTracesResponseSchema.parse(
      (await call('GET', `/api/projects/${projectId}/traces`)).json(),
    );
    expect(runs.runs[0]).toMatchObject({
      jobId: reviewJob,
      llmCalls: 1,
      engineRuns: 1,
      origin: 'fixture',
      llmCostMicroUsd: 0,
    });
  });

  it('JOB-NFR-06 · prompt records are redacted and visible to the project only (404 elsewhere)', async () => {
    const trace = traceResponseSchema.parse(
      (await call('GET', `/api/traces/${traceIdOf(reviewJob)}`)).json(),
    );
    const llm = trace.spans.find((s) => s.kind === 'llm')!;
    const url = `/api/traces/${trace.traceId}/spans/${llm.spanId}/prompt`;
    const prompt = promptRecordResponseSchema.parse((await call('GET', url)).json());
    expect(prompt.redactedMessages[0]!.text).toContain('[redacted]');
    expect(prompt.redactedMessages[0]!.text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    const foreign = await call('GET', url, undefined, {}, other);
    expect(foreign.statusCode).toBe(404);
    expect(
      (await call('GET', `/api/traces/${trace.traceId}`, undefined, {}, other)).statusCode,
    ).toBe(404);
    expect((await call('GET', `/api/jobs/${reviewJob}`, undefined, {}, other)).statusCode).toBe(
      404,
    );
    expect(
      (await call('GET', `/api/jobs/${reviewJob}/events`, undefined, {}, other)).statusCode,
    ).toBe(404);
  });

  it('JOB-FR-18 · a cache entry of project A is invisible to project B', async () => {
    const [b] = await t.asSystem((tx) =>
      tx
        .select({ id: projects.id, workspaceId: projects.workspaceId })
        .from(projects)
        .where(eq(projects.id, projectId)),
    );
    const otherProject = await newProject('Other', other);
    const [ob] = await t.asSystem((tx) =>
      tx
        .select({ workspaceId: projects.workspaceId })
        .from(projects)
        .where(eq(projects.id, otherProject.projectId)),
    );
    const cache = jobsOf(app)!.core.cache;
    await withTenant(t.db.db, b!.workspaceId!, (tx) =>
      cache.put(tx, {
        projectId,
        keyHash: 'k1',
        model: 'm',
        promptVersion: 'p',
        contextHash: 'c',
        response: { a: 1 },
        usage: null,
      }),
    );
    expect(
      await withTenant(t.db.db, b!.workspaceId!, (tx) => cache.get(tx, projectId, 'k1')),
    ).not.toBeNull();
    expect(
      await withTenant(t.db.db, ob!.workspaceId!, (tx) => cache.get(tx, projectId, 'k1')),
    ).toBeNull();
    expect(
      await withTenant(t.db.db, ob!.workspaceId!, (tx) =>
        cache.get(tx, otherProject.projectId, 'k1'),
      ),
    ).toBeNull();
  });

  it('JOB-FR-01 · idempotency: the same input returns the job; another input or requirement is 409', async () => {
    const body = {
      kind: 'review',
      projectId,
      versionId: headVersionId,
      idempotencyKey: 'review-key-1',
      input: { kind: 'review' },
    };
    const again = await submit(body);
    expect(again.statusCode).toBe(200);
    expect(createJobResponseSchema.parse(again.json()).jobId).toBe(reviewJob);
    const otherInput = await submit({
      ...body,
      input: { kind: 'review', proposalId: undefined },
      versionId: undefined,
    });
    // No versionId pins the head, which is the same version: same digest, same job.
    expect(otherInput.statusCode).toBe(200);
    const put = await call('PUT', `/api/projects/${projectId}/requirement`, {
      expectedRev: null,
      spec: requirement.spec,
      traits: requirement.traits,
      confirmed: true,
    });
    expect(put.statusCode).toBe(200);
    const changed = await submit(body);
    expect(changed.statusCode).toBe(409);
    expect(errorEnvelopeSchema.parse(changed.json()).code).toBe('E_IDEMPOTENCY_CONFLICT');
  });

  it('JOB-FR-12 · requirement revisions: PUT checks the pointer, GET reads any revision', async () => {
    const stale = await call('PUT', `/api/projects/${projectId}/requirement`, {
      expectedRev: null,
      spec: requirement.spec,
      traits: [],
      confirmed: false,
    });
    expect(stale.statusCode).toBe(409);
    expect(errorEnvelopeSchema.parse(stale.json()).code).toBe('E_STALE_REQUIREMENT');
    const rev = await call('GET', `/api/projects/${projectId}/requirements/1`);
    expect(rev.statusCode).toBe(200);
    expect(rev.json()).toMatchObject({ rev: 1, confirmed: true, source: 'user' });
    expect((await call('GET', `/api/projects/${projectId}/requirements/9`)).statusCode).toBe(404);
    const detail = projectDetailSchema.parse(
      (await call('GET', `/api/projects/${projectId}`)).json(),
    );
    expect(detail.requirement).toMatchObject({ rev: 1 });
  });

  it('kinds without a pipeline are refused at submission with 503 E_UNAVAILABLE', async () => {
    const response = await submit({
      kind: 'report',
      projectId,
      idempotencyKey: 'report-key-1',
      input: { kind: 'report', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa' },
    });
    expect(response.statusCode).toBe(503);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe('E_UNAVAILABLE');
  });

  it('JOB-FR-06 · before the attempt deadline the pipeline is asked to wrap up, and its outcome is kept', async () => {
    const started = Date.now();
    const response = await submit({
      kind: 'alternatives',
      projectId,
      idempotencyKey: 'alternatives-deadline-1',
      input: { kind: 'alternatives' },
    });
    expect(response.statusCode).toBe(202);
    const job = await settle(createJobResponseSchema.parse(response.json()).jobId);
    expect(job).toMatchObject({ status: 'degraded', error: { code: 'E_DEADLINE' } });
    expect(job.progress?.done).toBeGreaterThan(1);
    expect(Date.now() - started).toBeLessThan(9000);
  });

  it.each([
    ['between two steps', 'advise-cancel-1', 'How does it scale?'],
    ['during a model call that then gives up', 'advise-cancel-2', GIVES_UP],
  ])('JOB-FR-08 · cancel %s: 202 then done cancelled; terminal → 409', async (_, key, question) => {
    const response = await submit({
      kind: 'advise',
      projectId,
      idempotencyKey: key,
      input: { kind: 'advise', question },
    });
    const jobId = createJobResponseSchema.parse(response.json()).jobId;
    for (let i = 0; i < 100; i++) {
      const job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
      if (job.status === 'running' && (job.progress?.done ?? 0) >= 1) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const cancel = await call('POST', `/api/jobs/${jobId}/cancel`);
    expect(cancel.statusCode).toBe(202);
    expect(cancel.json()).toEqual({ status: 'running', cancelRequested: true });
    const job = await settle(jobId);
    expect(job).toMatchObject({ status: 'cancelled', error: null });
    const done = frames((await sse(jobId)).body).filter((f) => f.type === 'done');
    expect(done).toEqual([expect.objectContaining({ data: { status: 'cancelled' } })]);
    expect((await call('POST', `/api/jobs/${jobId}/cancel`)).statusCode).toBe(409);
  });

  it('JOB-07 · record, publish and replay: origin replay, zero ledger rows, local links', async () => {
    const recorded = await call('POST', '/api/recordings', {
      jobId: reviewJob,
      label: 'Checkout review',
    });
    expect(recorded.statusCode).toBe(201);
    const recording = recordingSchema.parse(recorded.json());
    expect(recording.visibility).toBe('team');
    const published = recordingSchema.parse(
      (await call('POST', `/api/recordings/${recording.recordingId}/publish`)).json(),
    );
    expect(published.visibility).toBe('judge');
    const listed = (await call('GET', '/api/recordings')).json();
    expect(listed.recordings.map((r: { recordingId: string }) => r.recordingId)).toContain(
      recording.recordingId,
    );

    // A fresh copy of the same sample under the same name: the same question, so the digest matches.
    const copy = await newProject('Checkout');
    const replayed = await submit({
      kind: 'review',
      projectId: copy.projectId,
      versionId: copy.headVersionId,
      idempotencyKey: 'replay-1',
      input: { kind: 'review', replay: { recordingId: recording.recordingId } },
    });
    expect(replayed.statusCode).toBe(202);
    const job = await settle(createJobResponseSchema.parse(replayed.json()).jobId);
    expect(job).toMatchObject({
      status: 'succeeded',
      origin: 'replay',
      llmCostMicroUsd: 0,
      tags: [],
    });
    const rows = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.jobId, job.jobId)),
    );
    expect(rows).toHaveLength(0);
    const events = frames((await sse(job.jobId)).body);
    expect(events.map((e) => e.type)).toEqual(
      frames((await sse(reviewJob)).body).map((e) => e.type),
    );
    const engineRun = events.find((e) => e.type === 'engine_run')!;
    const run = await call('GET', `/api/engine/runs/${engineRun.data.runId}`);
    expect(run.statusCode).toBe(200);
    expect(job.result?.id).not.toBe(
      jobSchema.parse((await call('GET', `/api/jobs/${reviewJob}`)).json()).result?.id,
    );
    expect((await call('GET', `/api/reports/${job.result!.id}`)).statusCode).toBe(200);
  });

  it('JOB-07 · an edited requirement ends E_REPLAY_MISMATCH naming the field, keeping nothing', async () => {
    const [rec] = await t.asSystem((tx) =>
      tx.select({ id: replayRecordings.id }).from(replayRecordings),
    );
    const copy = await newProject('Checkout');
    await call('PUT', `/api/projects/${copy.projectId}/requirement`, {
      expectedRev: null,
      spec: { ...requirement.spec, summary: 'Something else entirely' },
      traits: [],
      confirmed: true,
    });
    const replayed = await submit({
      kind: 'review',
      projectId: copy.projectId,
      versionId: copy.headVersionId,
      idempotencyKey: 'replay-2',
      input: { kind: 'review', replay: { recordingId: rec!.id } },
    });
    const job = await settle(createJobResponseSchema.parse(replayed.json()).jobId);
    expect(job.status).toBe('failed');
    expect(job.error?.code).toBe('E_REPLAY_MISMATCH');
    expect(job.error?.message).toContain('question.requirement');
    expect(job.result).toBeNull();
  });

  it('JOB-07 · row-level security: the Judges workspace sees published recordings only', async () => {
    const demoId = 'wsp_demojudgesworksp';
    await t.asSystem((tx) =>
      tx
        .insert(workspaces)
        .values({ id: demoId, name: 'Judges', kind: 'demo' })
        .onConflictDoNothing(),
    );
    await t.asSystem((tx) =>
      tx.update(replayRecordings).set({ visibility: 'team', publishedAt: null }),
    );
    const hidden = await withTenant(t.db.db, demoId, (tx) => tx.select().from(replayRecordings));
    expect(hidden).toHaveLength(0);
    await t.asSystem((tx) =>
      tx.update(replayRecordings).set({ visibility: 'judge', publishedAt: new Date() }),
    );
    const visible = await withTenant(t.db.db, demoId, (tx) => tx.select().from(replayRecordings));
    expect(visible.length).toBeGreaterThan(0);
  });

  it('apply · a draft proposal becomes one ai_draft version; dirty and second apply are refused', async () => {
    const project = await newProject('Drafted');
    const response = await submit({
      kind: 'draft',
      projectId: project.projectId,
      idempotencyKey: 'draft-key-1',
      input: { kind: 'draft', requirement: 'A checkout for flash sales at 1,000 RPS' },
    });
    const job = await settle(createJobResponseSchema.parse(response.json()).jobId);
    expect(job.proposal?.state).toBe('checked');
    const body = {
      expectedHeadVersionId: project.headVersionId,
      requirementRev: null,
      dirty: false,
    };
    const dirty = await call('POST', `/api/jobs/${job.jobId}/apply`, { ...body, dirty: true });
    expect(errorEnvelopeSchema.parse(dirty.json()).code).toBe('E_UNSAVED_EDITS');
    const applied = await call('POST', `/api/jobs/${job.jobId}/apply`, body);
    expect(applied.statusCode).toBe(201);
    expect(applied.json()).toMatchObject({ origin: 'ai_draft', requirementRev: null });
    // AIA-05: an assumed 2 KB stays apart from a confirmed one.
    const version = await call('GET', `/api/versions/${applied.json().versionId}`);
    expect(version.json()).toMatchObject({
      inputOrigins: { '/workload/rps': 'user', '/workload/payloadKB': 'assumed' },
    });
    const again = await call('POST', `/api/jobs/${job.jobId}/apply`, {
      ...body,
      expectedHeadVersionId: applied.json().versionId,
    });
    expect(errorEnvelopeSchema.parse(again.json()).code).toBe('E_JOB_STATE');
    const detail = projectDetailSchema.parse(
      (await call('GET', `/api/projects/${project.projectId}`)).json(),
    );
    expect(detail.project.headVersionId).toBe(applied.json().versionId);
  });

  it('apply · a changed head is E_HEAD_CHANGED for a draft unless confirmed', async () => {
    const project = await newProject('Drifted');
    const response = await submit({
      kind: 'draft',
      projectId: project.projectId,
      idempotencyKey: 'draft-key-2',
      input: { kind: 'draft', requirement: 'Another checkout' },
    });
    const job = await settle(createJobResponseSchema.parse(response.json()).jobId);
    const saved = await call('POST', `/api/projects/${project.projectId}/versions`, {
      parentId: project.headVersionId,
      clientRev: 2,
      doc: { ...I1, name: 'Edited by hand' },
      inputOrigins: {},
    });
    expect(saved.statusCode).toBe(201);
    const newHead = saved.json().versionId;
    const body = { expectedHeadVersionId: newHead, requirementRev: null, dirty: false };
    const refused = await call('POST', `/api/jobs/${job.jobId}/apply`, body);
    expect(errorEnvelopeSchema.parse(refused.json()).code).toBe('E_HEAD_CHANGED');
    const confirmed = await call('POST', `/api/jobs/${job.jobId}/apply`, {
      ...body,
      confirmChangedHead: true,
    });
    expect(confirmed.statusCode).toBe(201);
  });
  it("effort · the request's effort is stored, clamped to the platform cap, inherited by the review and traced", async () => {
    const project = await newProject('Effort');
    await t.asSystem(async (tx) => {
      await tx.insert(schema.platformSettings).values({ key: 'ai.maxEffort', value: 'high' });
      await tx.execute(sql`SELECT pg_notify('settings_changed', 'platform')`);
    });
    try {
      for (let i = 0; i < 50; i++) {
        const effective = await call('GET', `/api/workspaces/${project.workspaceId}/settings`);
        if (effective.json().values['ai.maxEffort'] === 'high') break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const response = await submit({
        kind: 'draft',
        projectId: project.projectId,
        idempotencyKey: 'effort-draft-1',
        input: { kind: 'draft', requirement: 'A checkout under a cap', effort: 'advanced' },
      });
      expect(response.statusCode).toBe(202);
      const jobId = createJobResponseSchema.parse(response.json()).jobId;
      const job = await settle(jobId);
      expect(job.effort).toBe('high');
      const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
      expect(row).toBeDefined();
      if (!row) return;
      expect((row.config as Record<string, unknown>)['ai.effort']).toBe('high');
      // The automatic review copies the draft's settings snapshot, effort included.
      const [review] = await t.asSystem((tx) =>
        tx
          .select()
          .from(jobs)
          .where(and(eq(jobs.kind, 'review'), eq(jobs.projectId, project.projectId))),
      );
      expect(review).toBeDefined();
      if (!review) return;
      expect((review.config as Record<string, unknown>)['ai.effort']).toBe('high');
      const followUp = await settle(review.id);
      expect(followUp.effort).toBe('high');
      await jobsOf(app)!.core.spans.flush();
      const trace = traceResponseSchema.parse(
        (await call('GET', `/api/traces/${traceIdOf(review.id)}`)).json(),
      );
      expect(trace.spans.find((s) => s.kind === 'llm')?.attrs['effort']).toBe('high');
      const runs = projectTracesResponseSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}/traces`)).json(),
      );
      expect(runs.runs.find((r) => r.jobId === jobId)?.effort).toBe('high');
    } finally {
      await t.asSystem(async (tx) => {
        await tx
          .delete(schema.platformSettings)
          .where(eq(schema.platformSettings.key, 'ai.maxEffort'));
        await tx.execute(sql`SELECT pg_notify('settings_changed', 'platform')`);
      });
    }
  });

  it('effort · the workspace default applies when the request has none; meta lists every level', async () => {
    const meta = metaSchema.parse((await call('GET', '/api/meta')).json());
    expect(meta.aiEfforts).toEqual(['low', 'medium', 'high', 'advanced']);
    const project = await newProject('EffortDefault');
    const patched = await call('PATCH', `/api/workspaces/${project.workspaceId}/settings`, {
      patch: { 'ai.effort': 'low' },
    });
    expect(patched.statusCode).toBe(200);
    const response = await submit({
      kind: 'review',
      projectId: project.projectId,
      versionId: project.headVersionId,
      idempotencyKey: 'effort-review-1',
      input: { kind: 'review' },
    });
    expect(response.statusCode).toBe(202);
    const job = await settle(createJobResponseSchema.parse(response.json()).jobId);
    expect(job.effort).toBe('low');
    const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, job.jobId)));
    expect(row).toBeDefined();
    if (!row) return;
    expect((row.config as Record<string, unknown>)['ai.effort']).toBe('low');
  });
});

describe.skipIf(!testDatabaseUrl())('job runner internals (module 08)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let cookie: string;
  let projectId: string;

  beforeAll(async () => {
    // No runner: the tests drive the claim, the dispatcher, the sweeper and boot reclaim themselves.
    t = await dbTestApp({ jobs: { runner: false, pipelines: { review: scripted }, fixtures } });
    app = t.app;
    ({ cookie } = await signUp(app));
    const created = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Internals', sample: 'I1' },
      headers: { cookie },
    });
    projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
  }, 60_000);
  afterAll(async () => t?.close());

  const submitReview = async (key: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/jobs',
      payload: { kind: 'review', projectId, idempotencyKey: key, input: { kind: 'review' } },
      headers: { cookie },
    });
    expect(response.statusCode).toBe(202);
    return createJobResponseSchema.parse(response.json()).jobId;
  };

  it('cancel · a queued job is cancelled at once (200) with done exactly once', async () => {
    const jobId = await submitReview('queued-cancel');
    const cancel = await app.inject({
      method: 'POST',
      url: `/api/jobs/${jobId}/cancel`,
      headers: { cookie },
    });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json()).toEqual({ status: 'cancelled' });
    const done = await t.asSystem((tx) =>
      tx
        .select()
        .from(jobEvents)
        .where(and(eq(jobEvents.jobId, jobId), eq(jobEvents.type, 'done'))),
    );
    expect(done).toHaveLength(1);
  });

  it('outbox · undispatched jobs are sent once per attempt; a re-send is absorbed', async () => {
    const core = jobsOf(app)!.core;
    const jobId = await submitReview('outbox-1');
    const sent: string[] = [];
    const fake = {
      start: async () => {},
      stop: async () => {},
      work: async () => {},
      send: async (_queue: string, _jobId: string, key: string) => {
        sent.push(key);
      },
    };
    const dispatcher = createDispatcher(core, fake);
    expect(await dispatcher.tick()).toBeGreaterThanOrEqual(1);
    expect(sent).toContain(dispatchKey(jobId, 0));
    expect(await dispatcher.tick()).toBe(0);

    // The real queue: the same dispatch key twice leaves one message (pg-boss `exclusive` + singleton key).
    const queue = pgBossQueue(t.db, { log: () => app.log });
    await queue.start();
    await queue.send('jobs.llm', jobId, dispatchKey(jobId, 0), 0);
    await queue.send('jobs.llm', jobId, dispatchKey(jobId, 0), 0);
    const messages = await t.db.pool.query(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'jobs.llm' AND singleton_key = $1`,
      [dispatchKey(jobId, 0)],
    );
    expect(messages.rows[0].n).toBe(1);
    await queue.stop();
  }, 30_000);

  it('fencing and revocation · a requeued attempt-1 runner can neither append nor publish', async () => {
    const core = jobsOf(app)!.core;
    const jobId = await submitReview('fencing-1');
    const first = await claim(core, jobId);
    expect(first).toMatchObject({ attempt: 1, status: 'running' });
    const ref = {
      jobId,
      projectId,
      workspaceId: first!.workspaceId,
      attempt: 1,
      owner: core.owner,
    };
    expect(
      await withOwnership(core, ref, (o) =>
        o.append('stage', { stage: 'a', label: 'A', index: 1, total: 1 }),
      ),
    ).toBe(1);

    // The sweeper requeues an expired lease and revokes ownership in the same UPDATE.
    await t.asSystem((tx) =>
      tx
        .update(jobs)
        .set({ leaseExpiresAt: sql`now() - interval '1 second'` })
        .where(eq(jobs.id, jobId)),
    );
    await createSweeper(core, new Map()).tick();
    const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
    expect(row).toMatchObject({
      status: 'queued',
      leaseOwner: null,
      dispatchedAt: null,
      attempt: 1,
    });
    await expect(
      withOwnership(core, ref, (o) =>
        o.append('stage', { stage: 'b', label: 'B', index: 1, total: 1 }),
      ),
    ).rejects.toBeInstanceOf(StaleAttempt);

    // Attempt 2 claims; the stale attempt still cannot write, and done exists exactly once after finalising.
    const second = await claim(core, jobId);
    expect(second?.attempt).toBe(2);
    await expect(withOwnership(core, ref, async () => 1)).rejects.toBeInstanceOf(StaleAttempt);
    await t.asSystem((tx) =>
      tx
        .update(jobs)
        .set({ leaseExpiresAt: sql`now() - interval '1 second'` })
        .where(eq(jobs.id, jobId)),
    );
    await createSweeper(core, new Map()).tick();
    const [final] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
    expect(final).toMatchObject({ status: 'failed', error: { code: 'E_LEASE_EXPIRED' } });
    await createSweeper(core, new Map()).tick();
    const done = await t.asSystem((tx) =>
      tx
        .select()
        .from(jobEvents)
        .where(and(eq(jobEvents.jobId, jobId), eq(jobEvents.type, 'done'))),
    );
    expect(done).toHaveLength(1);
    const seqs = await t.asSystem((tx) =>
      tx.select({ seq: jobEvents.seq }).from(jobEvents).where(eq(jobEvents.jobId, jobId)),
    );
    expect(seqs.map((s) => s.seq).sort((a, b) => a - b)).toEqual(seqs.map((_, i) => i + 1));
  });

  it('boot reclaim · a previous boot of this host is requeued at once; its reservations become unknown', async () => {
    const core = jobsOf(app)!.core;
    const jobId = await submitReview('reclaim-1');
    const claimed = await claim(core, jobId);
    expect(claimed).not.toBeNull();
    await t.asSystem(async (tx) => {
      await tx
        .update(jobs)
        .set({ leaseOwner: `${core.hostId}:previousboot` })
        .where(eq(jobs.id, jobId));
      await tx.insert(budgetLedger).values({
        id: 'led_reclaimreserved1',
        jobId,
        attempt: 1,
        task: 'review',
        model: 'fixture',
        reservedMicroUsd: 500n,
        status: 'reserved',
      });
    });
    expect(await bootReclaim(core)).toBe(1);
    const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
    expect(row).toMatchObject({ status: 'queued', leaseOwner: null, attempt: 1 });
    const [ledger] = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.id, 'led_reclaimreserved1')),
    );
    expect(ledger?.status).toBe('unknown');
    // A later settlement by reservation ID resolves it.
    await core.ledger.settle(t.db.db, 'led_reclaimreserved1', 300, { costSource: 'usage_rates' });
    const [settled] = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.id, 'led_reclaimreserved1')),
    );
    expect(settled).toMatchObject({
      status: 'settled',
      costMicroUsd: 300n,
      costSource: 'usage_rates',
    });
  });
});

describe.skipIf(!testDatabaseUrl())('budget ledger (module 08 JOB-03, T-16)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp();
  }, 60_000);
  afterAll(async () => t?.close());

  const clear = () => t.asSystem((tx) => tx.delete(budgetLedger));
  const reservation = (microUsd: number, tag: string | null = null) => ({
    jobId: null,
    attempt: null,
    task: 'review',
    model: 'm',
    microUsd,
    tag,
    keyClass: 'main' as const,
    workspaceId: null,
  });

  it('JOB-NFR-08 · two concurrent reservations that together exceed the cap: exactly one succeeds', async () => {
    await clear();
    const ledger = createLedger({ requireOpening: false });
    const outcomes = await Promise.all([
      t.db.db.transaction((tx) => ledger.reserve(tx, reservation(6_000_000))),
      t.db.db.transaction((tx) => ledger.reserve(tx, reservation(6_000_000))),
    ]);
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.find((o) => !o.ok)).toEqual({ ok: false, code: 'E_BUDGET_BLOCKED' });
  });

  it('thresholds · warn from 60 %, demo_only from 85 %; the demo reserve admits demo jobs only', async () => {
    await clear();
    const ledger = createLedger({ requireOpening: false });
    const summary = () =>
      ledger.summary(t.db.db, { workspaceId: 'wsp_nonexistentwsp23', ratesConfirmed: false });
    await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(6_000_000)));
    expect((await summary()).state).toBe('warn');
    await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(2_500_000)));
    expect((await summary()).state).toBe('demo_only');
    expect(await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(1)))).toEqual({
      ok: false,
      code: 'E_BUDGET_BLOCKED',
    });
    expect(
      (await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(1_000_000, 'demo')))).ok,
    ).toBe(true);
    // An unknown settlement keeps counting at its reservation.
    const [row] = await t.asSystem((tx) => tx.select().from(budgetLedger).limit(1));
    await ledger.settle(t.db.db, row!.id, null, { costSource: null });
    const after = await summary();
    expect(after.unknownUsageCalls).toBe(1);
    expect(after.reservedMicroUsd + after.spentMicroUsd).toBe(9_500_000);
  });

  it('IAM-FR-15 · a reservation over the workspace soft quota is refused; the global cap still holds', async () => {
    await clear();
    const ledger = createLedger({ requireOpening: false });
    const workspaceId = 'wsp_quotaworkspace23';
    await t.asSystem((tx) =>
      tx
        .insert(workspaces)
        .values({ id: workspaceId, name: 'Quota', kind: 'standard', llmQuotaMicroUsd: 1000n }),
    );
    const inWorkspace = (microUsd: number) => ({ ...reservation(microUsd), workspaceId });
    expect((await t.db.db.transaction((tx) => ledger.reserve(tx, inWorkspace(800)))).ok).toBe(true);
    expect(await t.db.db.transaction((tx) => ledger.reserve(tx, inWorkspace(300)))).toEqual({
      ok: false,
      code: 'E_WORKSPACE_QUOTA',
    });
    const summary = await ledger.summary(t.db.db, { workspaceId, ratesConfirmed: false });
    expect(summary.workspace).toEqual({
      workspaceId,
      spentMicroUsd: 0,
      reservedMicroUsd: 800,
      quotaMicroUsd: 1000,
    });
  });

  it('JOB-FR-17 · on crest every reservation is unreconciled until the one opening row exists', async () => {
    await clear();
    const ledger = createLedger({ requireOpening: true });
    expect(await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(10)))).toEqual({
      ok: false,
      code: 'E_LEDGER_UNRECONCILED',
    });
    const first = await openLedger(t.db.db, {
      microUsd: 500_000,
      status: 'unknown',
      source: 'probe report 1',
    });
    const second = await openLedger(t.db.db, { microUsd: 1, status: 'settled', source: 'again' });
    expect(first.created).toBe(true);
    expect(second).toMatchObject({
      created: false,
      id: first.id,
      microUsd: 500_000,
      source: 'probe report 1',
    });
    const openings = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.tag, 'opening')),
    );
    expect(openings).toHaveLength(1);
    expect(openings[0]).toMatchObject({ keyClass: 'probe', model: 'probe', status: 'unknown' });
    expect((await t.db.db.transaction((tx) => ledger.reserve(tx, reservation(10)))).ok).toBe(true);
    const summary = await ledger.summary(t.db.db, {
      workspaceId: 'wsp_nonexistentwsp23',
      ratesConfirmed: false,
    });
    // The opening row is counted once (finding 25).
    expect(summary.reservedMicroUsd).toBe(500_010);
    expect(summary.openingMicroUsd).toBe(500_000);
  });
});
