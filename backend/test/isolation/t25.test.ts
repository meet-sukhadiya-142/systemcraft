import { schema, withTenant } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  type ArchitectureDoc,
  createJobResponseSchema,
  createProjectResponseSchema,
  engineRunResponseSchema,
  EXPORT_MEDIA_TYPE,
  type Job,
  type Meta,
  type Pipeline,
  traceResponseSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import requirement from '@systemcraft/domain/fixtures/api/requirement.json' with { type: 'json' };
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { FixtureSource } from '#core/http/context.js';
import { dbTestApp, signUp } from '#core/testing.js';
import { jobsOf, traceIdOf } from '#modules/jobs/index.js';

// T-25 (module 06 IAM-06, a hard gate): two workspaces with one project each. For every route that names a
// resource, a member of A gets 404 for B's; a raw query under A's context returns no row of B; B's job ran
// under B's context; and with no context at all row-level security returns nothing (MTN-06). The route list
// comes from the app's own OpenAPI document, so a new route with an ID fails here until it is covered.

const I1 = i1 as ArchitectureDoc;
const answer = z.strictObject({ summary: z.string() });

const review: Pipeline = async function* (job, deps) {
  yield { type: 'stage', data: { stage: 'load', label: 'Loading', index: 1, total: 1 } };
  await deps.llm.call({
    task: 'review',
    schema: answer,
    projectId: job.projectId,
    contextHash: 't25',
    promptVersion: 'review@v1',
    messages: [{ role: 'user', content: 'Review this design for workspace B.' }],
  });
  await deps.engine.run({ doc: I1 });
  const reportId = await deps.store.saveReport({
    scenarioSetId: 'none',
    question: 'Review',
    narrative: { segments: [], withheldClaims: 0, origin: 'fixture' },
    status: 'complete',
    versions: {},
  });
  return { status: 'succeeded', result: { type: 'report', id: reportId } };
};

const advise: Pipeline = async function* (job, deps) {
  yield { type: 'stage', data: { stage: 'answer', label: 'Answering', index: 1, total: 1 } };
  const threadId = job.input.kind === 'advise' ? job.input.threadId : undefined;
  if (!threadId) return { status: 'failed', result: null };
  const messageId = await deps.store.saveAdvisorMessage({
    threadId,
    versionId: job.baseVersionId,
    role: 'assistant',
    createdAt: new Date().toISOString(),
  });
  return { status: 'succeeded', result: { type: 'advisor_message', id: messageId } };
};

const fixtures: FixtureSource = {
  index: async () => ({ 'review:default': 't25' }),
  read: async (task) =>
    task === 'review'
      ? {
          description: 'Synthetic review for the T-25 suite.',
          match: { task: 'review', scenarioId: 't25', promptVersion: 'review@v1' },
          status: 'ok',
          response: { summary: 'Fine.' },
          usage: null,
        }
      : undefined,
};

/** Routes whose ID is a capability or global data, not a tenant resource; each with the reason. */
const NOT_TENANT_SCOPED: Record<string, string> = {
  'GET /api/pricing/{snapshotId}': 'global, read-only pricing data shared by every workspace',
  'GET /api/invitations/{token}': 'the token is the capability; a member of A holds no token of B',
  'POST /api/invitations/{token}/accept':
    'the token is the capability; a member of A holds no token of B',
};

describe.skipIf(!testDatabaseUrl())('T-25 · tenant isolation (module 06 IAM-06)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  const a = { cookie: '', workspaceId: '', projectId: '', versionId: '' };
  const b = {
    cookie: '',
    userId: '',
    workspaceId: '',
    projectId: '',
    versionId: '',
    runId: '',
    jobId: '',
    reportId: '',
    threadId: '',
    scenarioSetId: '',
    scopeId: '',
    coverageId: '',
    certificateId: '',
    spanId: '',
    recordingId: '',
    invitationId: '',
    sessionId: '',
  };

  const call = (
    cookie: string,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, payload: payload as never, headers: { cookie } });

  const surgeOnB = () => ({
    projectId: b.projectId,
    basis: { versionId: b.versionId },
    multiplier: 3,
    mode: 'sustained',
  });

  /** B's stored set, compared from A's own project or from B's. */
  const compareWithB = (from: { projectId: string; versionId: string }) => ({
    projectId: from.projectId,
    target: { versionId: from.versionId },
    options: [
      { kind: 'version', versionId: from.versionId },
      { kind: 'scenario_option', scenarioSetId: b.scenarioSetId, optionId: 'C' },
    ],
  });

  const settle = async (jobId: string, cookie: string): Promise<Job> => {
    for (let i = 0; i < 200; i++) {
      const job = (await call(cookie, 'GET', `/api/jobs/${jobId}`)).json<Job>();
      if (!['queued', 'running'].includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('job did not finish');
  };

  beforeAll(async () => {
    t = await dbTestApp({
      jobs: {
        runner: true,
        pipelines: { review, advise },
        fixtures,
        timings: {
          dispatchIntervalMs: 100,
          sweepIntervalMs: 60_000,
          traceFlushMs: 50,
          deadlineMarginSec: 1,
        },
      },
    });
    app = t.app;

    const userA = await signUp(app);
    a.cookie = userA.cookie;
    a.workspaceId = userA.me.activeWorkspace.workspaceId;
    const createdA = createProjectResponseSchema.parse(
      (await call(a.cookie, 'POST', '/api/projects', { name: 'A', sample: 'I1' })).json(),
    );
    a.projectId = createdA.project.projectId;
    a.versionId = createdA.version.versionId;

    const userB = await signUp(app);
    b.cookie = userB.cookie;
    b.userId = userB.me.user.userId;
    b.workspaceId = userB.me.activeWorkspace.workspaceId;
    const created = createProjectResponseSchema.parse(
      (await call(b.cookie, 'POST', '/api/projects', { name: 'B', sample: 'I1' })).json(),
    );
    b.projectId = created.project.projectId;
    b.versionId = created.version.versionId;
    b.runId = engineRunResponseSchema.parse(
      (
        await call(b.cookie, 'POST', '/api/engine/runs', {
          projectId: b.projectId,
          versionId: b.versionId,
        })
      ).json(),
    ).runId;
    b.scenarioSetId = (await call(b.cookie, 'POST', '/api/scenarios/surge', surgeOnB())).json<{
      scenarioSetId: string;
    }>().scenarioSetId;
    await call(b.cookie, 'PUT', `/api/projects/${b.projectId}/requirement`, {
      expectedRev: null,
      spec: requirement.spec,
      traits: requirement.traits,
      confirmed: true,
    });
    const submitted = await call(b.cookie, 'POST', '/api/jobs', {
      kind: 'review',
      projectId: b.projectId,
      idempotencyKey: 't25-review-b',
      input: { kind: 'review' },
    });
    b.jobId = createJobResponseSchema.parse(submitted.json()).jobId;
    const job = await settle(b.jobId, b.cookie);
    expect(job.status).toBe('succeeded');
    b.reportId = job.result!.id;
    await jobsOf(app)!.core.spans.flush();
    const trace = traceResponseSchema.parse(
      (await call(b.cookie, 'GET', `/api/traces/${traceIdOf(b.jobId)}`)).json(),
    );
    b.spanId = trace.spans.find((s) => s.kind === 'llm')!.spanId;
    const advised = createJobResponseSchema.parse(
      (
        await call(b.cookie, 'POST', '/api/jobs', {
          kind: 'advise',
          projectId: b.projectId,
          idempotencyKey: 't25-advise-b',
          input: { kind: 'advise', question: 'Is it fine?' },
        })
      ).json(),
    );
    const adviseJob = await settle(advised.jobId, b.cookie);
    expect(adviseJob.status).toBe('succeeded');
    const [message] = await t.asSystem((tx) =>
      tx
        .select()
        .from(schema.advisorMessages)
        .where(eq(schema.advisorMessages.id, adviseJob.result!.id)),
    );
    b.threadId = message!.threadId;
    const searched = createJobResponseSchema.parse(
      (
        await call(b.cookie, 'POST', '/api/jobs', {
          kind: 'alternatives',
          projectId: b.projectId,
          idempotencyKey: 't25-search-b',
          input: { kind: 'alternatives' },
        })
      ).json(),
    );
    const { search } = await settle(searched.jobId, b.cookie);
    // Either proof has all three records.
    if (!search || search.status === 'INCOMPLETE') throw new Error('the search did not finish');
    ({ scopeId: b.scopeId, coverageId: b.coverageId, certificateId: b.certificateId } = search);
    b.recordingId = (
      await call(b.cookie, 'POST', '/api/recordings', { jobId: b.jobId, label: 'B review' })
    ).json<{ recordingId: string }>().recordingId;
    b.invitationId = (
      await call(b.cookie, 'POST', `/api/workspaces/${b.workspaceId}/invitations`, {
        role: 'editor',
      })
    ).json<{ invitation: { invitationId: string } }>().invitation.invitationId;
    b.sessionId = (await call(b.cookie, 'GET', '/api/me/sessions')).json<{
      sessions: { sessionId: string }[];
    }>().sessions[0]!.sessionId;
  }, 90_000);
  afterAll(async () => t?.close());

  /** Each path parameter of every route, filled with B's resource. */
  const paramValue = (path: string, name: string): string => {
    const values: Record<string, string> = {
      vid: b.versionId,
      runId: b.runId,
      scopeId: b.scopeId,
      coverageId: b.coverageId,
      certificateId: b.certificateId,
      traceId: traceIdOf(b.jobId),
      spanId: b.spanId,
      rev: '1',
      userId: b.userId,
      invitationId: b.invitationId,
      sessionId: b.sessionId,
      provider: 'openai',
    };
    if (name !== 'id') return values[name] ?? `unknown-${name}`;
    if (path.startsWith('/api/projects/')) return b.projectId;
    if (path.startsWith('/api/workspaces/')) return b.workspaceId;
    if (path.startsWith('/api/jobs/')) return b.jobId;
    if (path.startsWith('/api/reports/')) return b.reportId;
    if (path.startsWith('/api/advisor/threads/')) return b.threadId;
    if (path.startsWith('/api/recordings/')) return b.recordingId;
    if (path.startsWith('/api/scenarios/')) return b.scenarioSetId;
    return `unknown-${name}`;
  };

  /** A valid body (or query) for each route, so validation passes and authorisation answers. */
  const requestOf = (method: string, path: string): { query?: string; body?: unknown } => {
    switch (`${method} ${path}`) {
      case 'PATCH /api/projects/{id}':
      case 'PATCH /api/workspaces/{id}':
        return { body: { name: 'Taken over' } };
      case 'DELETE /api/workspaces/{id}':
        return { body: { confirmName: 'B' } };
      case 'POST /api/projects/{id}/versions':
        return { body: { parentId: b.versionId, clientRev: 1, doc: I1, inputOrigins: {} } };
      case 'PUT /api/projects/{id}/head':
        return { body: { versionId: b.versionId, expectedHeadVersionId: b.versionId } };
      case 'PUT /api/projects/{id}/requirement':
        return { body: { expectedRev: 1, spec: requirement.spec, traits: [], confirmed: true } };
      case 'POST /api/jobs/{id}/apply':
        return { body: { expectedHeadVersionId: b.versionId, requirementRev: 1, dirty: false } };
      case 'GET /api/engine/runs/{runId}/derivations':
        return { query: '?pointer=%2Fcost' };
      case 'PATCH /api/workspaces/{id}/members/{userId}':
        return { body: { role: 'viewer' } };
      case 'POST /api/workspaces/{id}/invitations':
        return { body: { role: 'editor' } };
      case 'PATCH /api/workspaces/{id}/settings':
        return { body: { patch: { 'workspace.defaultInviteRole': 'viewer' } } };
      case 'PUT /api/workspaces/{id}/ai-provider':
        return { body: { active: 'platform' } };
      case 'PUT /api/workspaces/{id}/ai-provider/keys/{provider}':
        return { body: { apiKey: 'sk-test-isolation-0123456789abcd' } };
      default:
        return {};
    }
  };

  it('a member of A gets 404 for B on every route that names a resource', async () => {
    const document = z
      .object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) })
      .parse(app.swagger());
    const checked: string[] = [];
    const failures: string[] = [];
    for (const [path, operations] of Object.entries(document.paths)) {
      if (!path.includes('{')) continue;
      for (const method of Object.keys(operations).map((m) => m.toUpperCase())) {
        if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) continue;
        const key = `${method} ${path}`;
        if (NOT_TENANT_SCOPED[key]) continue;
        const { query = '', body } = requestOf(method, path);
        const url =
          path.replace(/\{(\w+)\}/g, (_m, name: string) => paramValue(path, name)) + query;
        const response = await call(
          a.cookie,
          method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
          url,
          body,
        );
        checked.push(key);
        if (response.statusCode !== 404)
          failures.push(`${key} → ${response.statusCode} ${response.body.slice(0, 120)}`);
      }
    }
    expect(failures).toEqual([]);
    // The suite reaches every module's resources, not a vacuous subset.
    expect(checked).toEqual(
      expect.arrayContaining([
        'GET /api/projects/{id}',
        'GET /api/versions/{vid}',
        'GET /api/engine/runs/{runId}',
        'GET /api/jobs/{id}',
        'GET /api/jobs/{id}/events',
        'GET /api/traces/{traceId}',
        'GET /api/traces/{traceId}/spans/{spanId}/prompt',
        'GET /api/reports/{id}',
        'GET /api/scenarios/{id}',
        'GET /api/search/scopes/{scopeId}',
        'GET /api/search/coverage/{coverageId}',
        'GET /api/search/certificates/{certificateId}',
        'GET /api/advisor/threads/{id}',
        'POST /api/recordings/{id}/publish',
        'GET /api/workspaces/{id}/members',
        'DELETE /api/me/sessions/{sessionId}',
      ]),
    );
  });

  it('IDs in a request body are resolved in the caller workspace too (404)', async () => {
    const meta = (await call(a.cookie, 'GET', '/api/meta')).json<Meta>();
    const { findings: ofB } = (
      await call(b.cookie, 'GET', `/api/findings?projectId=${b.projectId}&versionId=${b.versionId}`)
    ).json<{ findings: { findingId: string }[] }>();
    const findingOfB = ofB[0]!.findingId;
    const attempts: [string, () => Promise<{ statusCode: number }>][] = [
      [
        'POST /api/engine/runs',
        () =>
          call(a.cookie, 'POST', '/api/engine/runs', {
            projectId: b.projectId,
            versionId: b.versionId,
          }),
      ],
      [
        'POST /api/scenarios/surge (B project)',
        () => call(a.cookie, 'POST', '/api/scenarios/surge', surgeOnB()),
      ],
      [
        'POST /api/scenarios/scaling (B project)',
        () =>
          call(a.cookie, 'POST', '/api/scenarios/scaling', {
            projectId: b.projectId,
            basis: { versionId: b.versionId },
            nodeId: 'db',
          }),
      ],
      [
        'POST /api/scenarios/swap (B project)',
        () =>
          call(a.cookie, 'POST', '/api/scenarios/swap', {
            projectId: b.projectId,
            basis: { versionId: b.versionId },
            target: { nodeId: 'gw', target: 'loadBalancer.alb' },
          }),
      ],
      [
        'POST /api/scenarios/compare (B project)',
        () => call(a.cookie, 'POST', '/api/scenarios/compare', compareWithB(b)),
      ],
      [
        'POST /api/scenarios/compare (B scenario set in A project)',
        () => call(a.cookie, 'POST', '/api/scenarios/compare', compareWithB(a)),
      ],
      [
        'POST /api/scenarios/surge (B version in A project)',
        () =>
          call(a.cookie, 'POST', '/api/scenarios/surge', {
            ...surgeOnB(),
            projectId: a.projectId,
          }),
      ],
      [
        'POST /api/jobs (B project)',
        () =>
          call(a.cookie, 'POST', '/api/jobs', {
            kind: 'review',
            projectId: b.projectId,
            idempotencyKey: 't25-a-into-b',
            input: { kind: 'review' },
          }),
      ],
      [
        'POST /api/jobs (search of a B version in A project)',
        () =>
          call(a.cookie, 'POST', '/api/jobs', {
            kind: 'alternatives',
            projectId: a.projectId,
            idempotencyKey: 't25-a-searches-b',
            input: { kind: 'alternatives', basis: { versionId: b.versionId } },
          }),
      ],
      [
        'POST /api/jobs (replay of B recording)',
        () =>
          call(a.cookie, 'POST', '/api/jobs', {
            kind: 'review',
            projectId: a.projectId,
            idempotencyKey: 't25-replay-b',
            input: { kind: 'review', replay: { recordingId: b.recordingId } },
          }),
      ],
      [
        'POST /api/recordings',
        () => call(a.cookie, 'POST', '/api/recordings', { jobId: b.jobId, label: 'Stolen' }),
      ],
      [
        'GET /api/findings (B version)',
        () =>
          call(a.cookie, 'GET', `/api/findings?projectId=${b.projectId}&versionId=${b.versionId}`),
      ],
      [
        'PATCH /api/findings/:id',
        () => call(a.cookie, 'PATCH', `/api/findings/${findingOfB}`, { status: 'dismissed' }),
      ],
      [
        'POST /api/import (into B)',
        () =>
          call(a.cookie, 'POST', '/api/import', {
            projectId: b.projectId,
            name: 'X',
            file: {
              mediaType: EXPORT_MEDIA_TYPE,
              formatVersion: '1.0',
              exportedAt: new Date().toISOString(),
              doc: I1,
              inputOrigins: {},
              versions: {
                engine: meta.versions.engine,
                catalog: meta.versions.catalog,
                pricingSnapshot: meta.versions.pricingSnapshot,
                assumptions: meta.versions.assumptions,
                knowledge: meta.versions.knowledge,
              },
              digests: {},
              requirement: null,
              verification: null,
            },
          }),
      ],
    ];
    const outcomes = await Promise.all(
      attempts.map(async ([name, run]) => [name, (await run()).statusCode] as const),
    );
    for (const [name, status] of outcomes) expect([name, status]).toEqual([name, 404]);
    const listed = (await call(a.cookie, 'GET', '/api/recordings')).json<{
      recordings: { recordingId: string }[];
    }>();
    expect(listed.recordings.map((r) => r.recordingId)).not.toContain(b.recordingId);
    const projects = (await call(a.cookie, 'GET', '/api/projects')).json<{
      projects: { projectId: string }[];
    }>();
    expect(projects.projects.map((p) => p.projectId)).toEqual([a.projectId]);
  });

  it("a raw query under A's context returns no row of B; B's job and evidence live under B's context", async () => {
    const tables = {
      projects: schema.projects,
      graphVersions: schema.graphVersions,
      requirementRevisions: schema.requirementRevisions,
      engineRuns: schema.engineRuns,
      jobs: schema.jobs,
      jobEvents: schema.jobEvents,
      traceSpans: schema.traceSpans,
      llmPrompts: schema.llmPrompts,
      llmCache: schema.llmCache,
      reports: schema.reports,
      findings: schema.findings,
      advisorThreads: schema.advisorThreads,
      advisorMessages: schema.advisorMessages,
      replayRecordings: schema.replayRecordings,
      workspaceSettings: schema.workspaceSettings,
    };
    for (const [name, table] of Object.entries(tables)) {
      const underB = await withTenant(t.db.db, b.workspaceId, (tx) => tx.select().from(table));
      const underA = await withTenant(t.db.db, a.workspaceId, (tx) => tx.select().from(table));
      const leaked = underA.filter(
        (row) => JSON.stringify(row).includes(b.projectId) || JSON.stringify(row).includes(b.jobId),
      );
      expect([name, leaked.length]).toEqual([name, 0]);
      if (
        [
          'projects',
          'jobs',
          'jobEvents',
          'traceSpans',
          'llmPrompts',
          'llmCache',
          'reports',
        ].includes(name)
      ) {
        expect([name, underB.length > 0]).toEqual([name, true]);
      }
    }
  });

  it('MTN-06 · with no context at all, row-level security returns nothing', async () => {
    for (const table of [
      schema.projects,
      schema.graphVersions,
      schema.engineRuns,
      schema.jobs,
      schema.jobEvents,
      schema.traceSpans,
      schema.llmPrompts,
      schema.llmCache,
      schema.reports,
      schema.replayRecordings,
    ]) {
      const rows = await t.db.db.select().from(table);
      // Templates (global samples) are the only rows visible without a workspace.
      expect(rows.filter((row) => !('isTemplate' in row && row.isTemplate))).toEqual([]);
    }
  });
});
