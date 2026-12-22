import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorEnvelopeSchema, labelSchema, metaSchema } from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dbTestApp, signUp, testApp, testEnv } from '../testing.js';
import { BODY_LIMIT } from './app.js';
import { CONTENT_SECURITY_POLICY } from '../security/headers.js';

let app: FastifyInstance;
afterEach(async () => app?.close());
const withDb = describe.skipIf(!testDatabaseUrl());

/** Adds a route that exercises the validation and error paths (registered before ready). */
function withProbeRoute(instance: FastifyInstance) {
  instance.withTypeProvider<ZodTypeProvider>().post(
    '/api/probe/:id',
    {
      schema: {
        params: z.object({ id: z.string().regex(/^prj_[a-z2-7]{16}$/) }),
        querystring: z.object({ limit: z.coerce.number().int().max(10).optional() }),
        body: z.object({ label: labelSchema, count: z.number().int() }),
      },
    },
    async (request) => {
      if (request.body.count === 500) throw new Error('database password leaked in stack');
      return { ok: true };
    },
  );
}
const probeUrl = '/api/probe/prj_aaaaaaaaaaaaaaaa';

describe('request pipeline', () => {
  it('serves /healthz and sets a request id', async () => {
    ({ app } = await testApp());
    const response = await app.inject('/healthz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(/^req_[a-z2-7]{16}$/);
  });

  it('ignores a client-supplied request id', async () => {
    ({ app } = await testApp());
    const response = await app.inject({ url: '/healthz', headers: { 'x-request-id': 'evil' } });
    expect(response.headers['x-request-id']).not.toBe('evil');
  });

  it('sets the security headers, and HSTS only over HTTPS', async () => {
    ({ app } = await testApp());
    const response = await app.inject('/healthz');
    expect(response.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('reports not ready without a database', async () => {
    ({ app } = await testApp());
    const response = await app.inject('/readyz');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'not ready',
      checks: { db: 'unreachable', migrations: 'unknown', bundles: 'ok' },
    });
  });

  it('answers 503 shutting down once shutdown starts', async () => {
    let lifecycle;
    ({ app, lifecycle } = await testApp());
    await app.ready();
    void lifecycle.shutdown('test');
    const response = await app.inject('/readyz');
    expect(response.statusCode).toBe(503);
    expect(response.json().status).toBe('shutting down');
  });

  it('serves /api/meta publicly without any provider value', async () => {
    ({ app } = await testApp({
      env: testEnv({
        LLM_TRANSPORT: 'direct',
        LLM_BASE_URL: 'https://secret-gateway.example.com',
        LLM_API_KEY: 'sk-secret',
      }),
    }));
    const response = await app.inject('/api/meta');
    expect(response.statusCode).toBe(200);
    const meta = metaSchema.parse(response.json());
    expect(meta).toMatchObject({
      appEnv: 'local',
      aiMode: 'live',
      routesVerified: false,
      signup: { accessCodeRequired: false },
    });
    expect(response.body).not.toMatch(/secret-gateway|sk-secret|LLM_/);
  });

  it('reports simulated mode with routesVerified null', async () => {
    ({ app } = await testApp());
    expect((await app.inject('/api/meta')).json()).toMatchObject({
      aiMode: 'simulated',
      routesVerified: null,
    });
  });
});

withDb('error envelope', () => {
  // One app and account for the suite; `shared` is not the per-test `app` that afterEach closes.
  let shared: Awaited<ReturnType<typeof dbTestApp>>;
  let signedIn: string;
  beforeAll(async () => {
    shared = await dbTestApp();
    withProbeRoute(shared.app);
    ({ cookie: signedIn } = await signUp(shared.app));
  });
  afterAll(async () => shared?.close());
  const setup = async () => signedIn;
  const post = (cookie: string, url: string, payload: unknown, headers = {}) =>
    shared.app.inject({
      method: 'POST',
      url,
      payload: payload as string,
      headers: { cookie, ...headers },
    });

  it('answers unknown /api routes with 404 E_NOT_FOUND', async () => {
    const cookie = await setup();
    const response = await shared.app.inject({ url: '/api/nope', headers: { cookie } });
    expect(response.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(response.json())).toMatchObject({ code: 'E_NOT_FOUND' });
  });

  it('maps a bad body to 422 E_VALIDATION with JSON Pointer details', async () => {
    const cookie = await setup();
    const response = await post(cookie, probeUrl, { label: 'ok', count: 'x' });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'E_VALIDATION',
      details: [{ field: '/count' }],
      nodeId: null,
      edgeId: null,
    });
  });

  it('maps a text limit to 422 E_TEXT_LIMIT', async () => {
    const cookie = await setup();
    const response = await post(cookie, probeUrl, { label: 'x'.repeat(61), count: 1 });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'E_TEXT_LIMIT', details: [{ field: '/label' }] });
  });

  it('maps a bad query string to 400 and a bad path parameter to 404', async () => {
    const cookie = await setup();
    const body = { label: 'ok', count: 1 };
    expect((await post(cookie, `${probeUrl}?limit=99`, body)).json().code).toBe('E_BAD_REQUEST');
    const badId = await post(cookie, '/api/probe/prj_NOPE', body);
    expect([badId.statusCode, badId.json().code]).toEqual([404, 'E_NOT_FOUND']);
  });

  it('rejects non-JSON bodies and malformed JSON with 400 E_BAD_REQUEST', async () => {
    const cookie = await setup();
    const text = await post(cookie, probeUrl, 'hello', { 'content-type': 'text/plain' });
    expect([text.statusCode, text.json().code]).toEqual([400, 'E_BAD_REQUEST']);
    const broken = await post(cookie, probeUrl, '{"label":', {
      'content-type': 'application/json',
    });
    expect([broken.statusCode, broken.json().code]).toEqual([400, 'E_BAD_REQUEST']);
  });

  it('rejects a body over 1 MiB with 413 E_PAYLOAD_TOO_LARGE', async () => {
    const cookie = await setup();
    const big = JSON.stringify({ label: 'x', count: 1, pad: 'y'.repeat(BODY_LIMIT) });
    const response = await post(cookie, probeUrl, big, { 'content-type': 'application/json' });
    expect([response.statusCode, response.json().code]).toEqual([413, 'E_PAYLOAD_TOO_LARGE']);
  });

  it('hides internals behind 500 E_INTERNAL', async () => {
    const cookie = await setup();
    const response = await post(cookie, probeUrl, { label: 'ok', count: 500 });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      code: 'E_INTERNAL',
      message: 'Internal error.',
      details: [],
      nodeId: null,
      edgeId: null,
    });
  });
});

describe('sign-in check', () => {
  it('refuses /api routes without a session, even without a database', async () => {
    ({ app } = await testApp());
    withProbeRoute(app);
    const response = await app.inject({ method: 'POST', url: probeUrl, payload: {} });
    expect([response.statusCode, response.json().code]).toEqual([401, 'E_UNAUTHENTICATED']);
  });

  it('rejects a forged cookie without reaching the database', async () => {
    ({ app } = await testApp());
    const response = await app.inject({ url: '/api/me', headers: { cookie: 'sc_session=forged' } });
    expect([response.statusCode, response.json().code]).toEqual([401, 'E_UNAUTHENTICATED']);
  });
});

withDb('general API limit', () => {
  it('applies per session', async () => {
    const shared = await dbTestApp({ env: testEnv({ RATE_LIMIT_API_PER_MIN: '60' }) });
    try {
      const { cookie } = await signUp(shared.app);
      let last;
      for (let i = 0; i < 61; i++)
        last = await shared.app.inject({ url: '/api/me', headers: { cookie } });
      expect([last!.statusCode, last!.json().code]).toEqual([429, 'E_RATE_LIMITED']);
      expect((await shared.app.inject('/healthz')).statusCode).toBe(200);
    } finally {
      await shared.close();
    }
  });
});

describe('web app', () => {
  const dist = mkdtempSync(join(tmpdir(), 'sc-web-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>SystemCraft</title>');
  writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');

  it('serves index.html for client routes with no-cache, and hashed assets as immutable', async () => {
    ({ app } = await testApp({ webDist: dist }));
    const page = await app.inject({ url: '/projects/x', headers: { accept: 'text/html' } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('SystemCraft');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['content-security-policy']).toBeDefined();
    const asset = await app.inject('/assets/app-abc123.js');
    expect(asset.headers['cache-control']).toContain('immutable');
  });

  it('still answers unknown /api paths with the envelope', async () => {
    ({ app } = await testApp({ webDist: dist }));
    const response = await app.inject({ url: '/api/nope', headers: { accept: 'text/html' } });
    expect(response.statusCode).toBe(401);
  });
});
