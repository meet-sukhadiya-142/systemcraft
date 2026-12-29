import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  createJobResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  type Pipeline,
} from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FixtureSource } from '#core/http/context.js';
import { dbTestApp, signUp } from '#core/testing.js';

// Bug bash AI-01, AI-02, AI-03 and AI-07: what submission, the AI job limit and the job routes answer. No runner,
// so every job stays queued; the review pipeline is never run.

const idle: Pipeline = async function* () {
  yield { type: 'stage', data: { stage: 'load', label: 'Loading', index: 1, total: 1 } };
  return { status: 'succeeded', result: null };
};
const fixtures: FixtureSource = { index: async () => ({}), read: async () => undefined };

describe.skipIf(!testDatabaseUrl())('job submission and access (bug bash AI area)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;

  beforeAll(async () => {
    t = await dbTestApp({
      jobs: { runner: false, pipelines: { review: idle, advise: idle, draft: idle }, fixtures },
    });
    app = t.app;
  }, 60_000);
  afterAll(async () => t?.close());

  const call = (
    cookie: string,
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, payload: payload as never, headers: { cookie } });

  const newProject = async (cookie: string) => {
    const created = await call(cookie, 'POST', '/api/projects', { name: 'Checkout', sample: 'I1' });
    expect(created.statusCode).toBe(201);
    return createProjectResponseSchema.parse(created.json()).project.projectId;
  };

  const review = (cookie: string, projectId: string, key: string) =>
    call(cookie, 'POST', '/api/jobs', {
      kind: 'review',
      projectId,
      idempotencyKey: key,
      input: { kind: 'review' },
    });

  const envelope = (response: { json: () => unknown }) => {
    const { code, message } = errorEnvelopeSchema.parse(response.json());
    return { code, message };
  };

  it('AI-01 · a blank advise question or draft requirement is 422 E_VALIDATION', async () => {
    const { cookie } = await signUp(app);
    const projectId = await newProject(cookie);
    for (const question of ['', '     ', '\n\n\t']) {
      const response = await call(cookie, 'POST', '/api/jobs', {
        kind: 'advise',
        projectId,
        idempotencyKey: `blank-${question.length}-question`,
        input: { kind: 'advise', question },
      });
      expect(response.statusCode).toBe(422);
      expect(envelope(response).code).toBe('E_VALIDATION');
    }
    const draft = await call(cookie, 'POST', '/api/jobs', {
      kind: 'draft',
      projectId,
      idempotencyKey: 'blank-requirement',
      input: { kind: 'draft', requirement: '   ' },
    });
    expect(draft.statusCode).toBe(422);
    expect(envelope(draft).code).toBe('E_VALIDATION');
  });

  it('AI-02 and AI-03 · at the limit a retry returns its job; a new job is 429 with Retry-After', async () => {
    const { cookie } = await signUp(app);
    const projectId = await newProject(cookie);
    const first = await review(cookie, projectId, 'limit-key-0');
    expect(first.statusCode).toBe(202);
    const jobId = createJobResponseSchema.parse(first.json()).jobId;
    // The default limit is 10 AI jobs per user in 10 minutes.
    for (let i = 1; i < 10; i++) {
      expect((await review(cookie, projectId, `limit-key-${i}`)).statusCode).toBe(202);
    }
    const refused = await review(cookie, projectId, 'limit-key-10');
    expect(refused.statusCode).toBe(429);
    expect(envelope(refused).code).toBe('E_RATE_LIMITED');
    const details = errorEnvelopeSchema.parse(refused.json()).details as {
      retryAfterSec?: number;
    }[];
    const wait = details.find((d) => d.retryAfterSec !== undefined)?.retryAfterSec;
    expect(wait).toBeGreaterThan(0);
    expect(refused.headers['retry-after']).toBe(String(wait));
    // The general per-minute limit's headers describe another limit, so the AI job 429 leaves them out.
    expect(refused.headers['x-ratelimit-limit']).toBeUndefined();
    expect(refused.headers['x-ratelimit-remaining']).toBeUndefined();

    const retried = await review(cookie, projectId, 'limit-key-0');
    expect(retried.statusCode).toBe(200);
    expect(createJobResponseSchema.parse(retried.json()).jobId).toBe(jobId);
  });

  it("AI-07 · cancel and apply answer another workspace's job like a made-up job ID", async () => {
    const owner = await signUp(app);
    const stranger = await signUp(app);
    const projectId = await newProject(owner.cookie);
    const jobId = createJobResponseSchema.parse(
      (await review(owner.cookie, projectId, 'foreign-key-1')).json(),
    ).jobId;
    const madeUp = 'job_aaaaaaaaaaaaaaaa';
    for (const action of ['cancel', 'apply'] as const) {
      const body =
        action === 'apply'
          ? { expectedHeadVersionId: 'ver_aaaaaaaaaaaaaaaa', requirementRev: null, dirty: false }
          : undefined;
      const foreign = await call(stranger.cookie, 'POST', `/api/jobs/${jobId}/${action}`, body);
      const missing = await call(stranger.cookie, 'POST', `/api/jobs/${madeUp}/${action}`, body);
      expect([foreign.statusCode, envelope(foreign)]).toEqual([
        404,
        { code: 'E_NOT_FOUND', message: 'No such job.' },
      ]);
      expect(foreign.json()).toEqual(missing.json());
    }
  });

  it('AI-07 · a job of a deleted project answers "No such job." to cancel, apply and read', async () => {
    const { cookie } = await signUp(app);
    const projectId = await newProject(cookie);
    const jobId = createJobResponseSchema.parse(
      (await review(cookie, projectId, 'deleted-key-1')).json(),
    ).jobId;
    expect((await call(cookie, 'DELETE', `/api/projects/${projectId}`)).statusCode).toBe(200);
    for (const [method, url, body] of [
      ['POST', `/api/jobs/${jobId}/cancel`, undefined],
      [
        'POST',
        `/api/jobs/${jobId}/apply`,
        { expectedHeadVersionId: 'ver_aaaaaaaaaaaaaaaa', requirementRev: null, dirty: false },
      ],
      ['GET', `/api/jobs/${jobId}`, undefined],
    ] as const) {
      const response = await call(cookie, method, url, body);
      expect([response.statusCode, envelope(response)]).toEqual([
        404,
        { code: 'E_NOT_FOUND', message: 'No such job.' },
      ]);
    }
  });
});
