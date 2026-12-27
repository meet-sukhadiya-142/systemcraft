import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  AI_EFFORTS,
  aiProviderStateSchema,
  createJobResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  jobSchema,
  type Pipeline,
  providerKeyResultSchema,
} from '@systemcraft/domain';
import { PRESETS } from '@systemcraft/llm';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { dbTestApp, signUp, testEnv } from '#core/testing.js';
import { existsSync } from 'node:fs';
import { paths } from '#core/config/paths.js';
import type { ModuleContext } from '#core/http/context.js';
import { simulatedAiStatus } from '#core/llm/discovery.js';
import { createProviderKeys, routesOf } from './credentials.js';
import { openKey, sealKey } from './seal.js';

// Module 09 KEY-02/KEY-03 (D-44 as built under D-50) against a real PostgreSQL, with row-level security on.
// The provider is a stand-in `fetch`: no test reaches the network, and every key here is a sentinel that must
// appear nowhere except as ciphertext.

const { auditEvents, budgetLedger, jobs, providerCredentials } = schema;

const SENTINEL = 'sk-test-SENTINEL-0123456789abcdefWXYZ';
const OTHER_KEY = 'sk-test-REPLACEMENT-9876543210zyxw4321';

/** Every model the OpenAI preset routes, so a check of the stand-in verifies all four AI levels. */
const OPENAI_MODELS = [
  ...new Set(
    AI_EFFORTS.flatMap((effort) =>
      Object.values(PRESETS.openai.efforts[effort]).flatMap((route) =>
        [route.primary, route.fallback].filter((m): m is string => Boolean(m)),
      ),
    ),
  ),
];

describe('the routes of a saved key', () => {
  it('keep the models its check found, and take everything else from the code', () => {
    // As a key saved before the Claude caps were raised has them.
    const old = Object.fromEntries(
      AI_EFFORTS.map((effort) => [
        effort,
        {
          fast: { primary: 'Hack-C-haiku-5-5', fallback: null },
          design: { primary: null, fallback: null },
        },
      ]),
    );
    const { low } = routesOf({ provider: 'crest', routes: old });
    expect(low.fast).toEqual(PRESETS.crest.efforts.low.fast);
    expect(low.fast.outputCapFactor).toBeGreaterThan(1);
    expect(low.design.primary).toBeNull();
    expect(low.critic).toEqual(PRESETS.crest.efforts.low.critic);
    for (const routes of [null, 'broken'])
      expect(routesOf({ provider: 'openai', routes })).toEqual(PRESETS.openai.efforts);
  });
});

interface Seen {
  url: string;
  authorization: string | null;
}

/** The stand-in provider: `mode` decides how it answers; every request is recorded. */
function standIn() {
  const seen: Seen[] = [];
  let mode: 'ok' | 'reject' | 'down' | 'no-models' = 'ok';
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
    seen.push({ url, authorization: headers.get('authorization') });
    if (mode === 'down')
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    if (mode === 'reject') {
      return Response.json(
        { error: { message: `Incorrect API key provided: ${SENTINEL}`, code: 'invalid_api_key' } },
        { status: 401 },
      );
    }
    if (url.endsWith('/v1/models')) {
      const ids = mode === 'no-models' ? ['some-other-model'] : OPENAI_MODELS;
      return Response.json({ object: 'list', data: ids.map((id) => ({ id, object: 'model' })) });
    }
    if (url.endsWith('/v1/chat/completions')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model: string };
      return Response.json({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: '{"summary":"Looks fine."}', refusal: null },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 12, total_tokens: 132 },
      });
    }
    return new Response('not found', { status: 404 });
  });
  return {
    fetch,
    seen,
    set: (next: typeof mode) => {
      mode = next;
    },
  };
}

const reviewOutput = z.strictObject({ summary: z.string() });

/** One AI call through the job's LLM port, so the test sees which key and ledger class it used. */
const oneCall: Pipeline = async function* (job, deps) {
  yield { type: 'progress', data: { done: 0, total: 1, unit: 'steps' } };
  const answer = await deps.llm.call({
    task: 'review',
    schema: reviewOutput,
    projectId: job.projectId,
    contextHash: 'provider-keys',
    promptVersion: 'review@v1',
    messages: [{ role: 'user', content: 'Review the checkout design.' }],
  });
  return answer.status === 'ok'
    ? { status: 'succeeded', result: null }
    : {
        status: 'failed',
        result: null,
        error: { code: 'E_GATEWAY_UNAVAILABLE', message: `call ${answer.status}` },
      };
};

describe('KEY-02 sealing', () => {
  const kek = Buffer.alloc(32, 3);
  const binding = {
    workspaceId: 'wsp_a',
    credentialId: 'pcr_a',
    provider: 'openai',
    endpoint: 'https://api.openai.com',
  };

  it('opens what it sealed, and the ciphertext does not contain the key', () => {
    const sealed = sealKey(kek, binding, SENTINEL);
    expect(sealed.nonce).toHaveLength(12);
    expect(sealed.ciphertext.includes(Buffer.from(SENTINEL))).toBe(false);
    expect(openKey(kek, binding, sealed)).toBe(SENTINEL);
  });

  it.each([
    ['another workspace', { workspaceId: 'wsp_b' }],
    ['another credential row', { credentialId: 'pcr_b' }],
    ['another provider type', { provider: 'crest' }],
    ['another endpoint', { endpoint: 'https://evil.example' }],
  ])('a ciphertext moved to %s does not open', (_, change) => {
    const sealed = sealKey(kek, binding, SENTINEL);
    expect(openKey(kek, { ...binding, ...change }, sealed)).toBeNull();
  });

  it('a different key-encryption key or a tampered ciphertext does not open', () => {
    const sealed = sealKey(kek, binding, SENTINEL);
    expect(openKey(Buffer.alloc(32, 4), binding, sealed)).toBeNull();
    const tampered = Buffer.from(sealed.ciphertext);
    tampered[0] = tampered[0]! ^ 1;
    expect(openKey(kek, binding, { ...sealed, ciphertext: tampered })).toBeNull();
  });

  it('two seals of the same key differ (fresh nonce per write)', () => {
    const a = sealKey(kek, binding, SENTINEL);
    const b = sealKey(kek, binding, SENTINEL);
    expect(a.nonce.equals(b.nonce)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl())('KEY-02/KEY-03 workspace AI provider keys', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let owner: string;
  let workspaceId: string;
  let editor: string;
  const logs: string[] = [];
  const provider = standIn();

  beforeAll(async () => {
    vi.stubGlobal('fetch', provider.fetch);
    t = await dbTestApp({
      logStream: { write: (line) => void logs.push(line) },
      jobs: {
        runner: true,
        pipelines: { advise: oneCall },
        timings: { dispatchIntervalMs: 100, sweepIntervalMs: 60_000, traceFlushMs: 50 },
      },
    });
    app = t.app;
    const signed = await signUp(app);
    owner = signed.cookie;
    workspaceId = signed.me.activeWorkspace.workspaceId;
    // A second member with the editor role, through an invitation.
    const invite = await call('POST', `/api/workspaces/${workspaceId}/invitations`, {
      role: 'editor',
    });
    expect(invite.statusCode).toBe(201);
    const token = (invite.json() as { url: string }).url.split('/invite/')[1]!;
    ({ cookie: editor } = await signUp(app, { invitationToken: token }));
  }, 60_000);
  afterEach(() => provider.set('ok'));
  afterAll(async () => {
    await t?.close();
    vi.unstubAllGlobals();
  });

  function call(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    as = owner,
  ) {
    return app.inject({ method, url, payload: payload as never, headers: { cookie: as } });
  }
  const base = (ws = workspaceId) => `/api/workspaces/${ws}/ai-provider`;
  /** A fresh owner in a workspace of their own, so its key checks have their own limit. */
  const freshOwner = async () => {
    const signed = await signUp(app);
    return { cookie: signed.cookie, ws: signed.me.activeWorkspace.workspaceId };
  };
  const stateOf = async (as = owner) =>
    aiProviderStateSchema.parse((await call('GET', base(), undefined, as)).json());
  const credentials = () =>
    t.asSystem((tx) =>
      tx.select().from(providerCredentials).where(eq(providerCredentials.workspaceId, workspaceId)),
    );
  const errorOf = (body: string) => errorEnvelopeSchema.parse(JSON.parse(body));

  it('starts on the platform AI; Crest is not offered without CREST_GATEWAY_URL', async () => {
    const state = await stateOf();
    expect(state).toMatchObject({
      active: 'platform',
      aiAvailable: true,
      mode: 'simulated',
      canManage: true,
    });
    expect(state.providers).toEqual([
      { provider: 'crest', offered: false, key: null },
      { provider: 'openai', offered: true, key: null },
    ]);
    const crest = await call('PUT', `${base()}/keys/crest`, { apiKey: SENTINEL });
    expect(crest.statusCode).toBe(404);
    expect(errorOf(crest.body).code).toBe('E_FEATURE_DISABLED');
  });

  it('a rejected key, an unreachable provider and an account without the models store nothing', async () => {
    const other = await freshOwner();
    const put = () =>
      call('PUT', `${base(other.ws)}/keys/openai`, { apiKey: SENTINEL }, other.cookie);
    provider.set('reject');
    const rejected = await put();
    expect(rejected.statusCode).toBe(422);
    expect(errorOf(rejected.body)).toMatchObject({
      code: 'E_PROVIDER_KEY_INVALID',
      details: [{ reason: 'rejected' }],
    });
    expect(rejected.body).not.toContain(SENTINEL);

    provider.set('down');
    const down = await put();
    expect(down.statusCode).toBe(503);
    expect(errorOf(down.body).code).toBe('E_PROVIDER_UNREACHABLE');

    provider.set('no-models');
    const noModels = await put();
    expect(noModels.statusCode).toBe(422);
    expect(errorOf(noModels.body).details).toEqual([
      { field: '/apiKey', reason: 'models_unavailable' },
    ]);
    expect(noModels.body).not.toContain('gpt-');

    const stored = await t.asSystem((tx) =>
      tx.select().from(providerCredentials).where(eq(providerCredentials.workspaceId, other.ws)),
    );
    expect(stored).toEqual([]);
    expect((await stateOf()).active).toBe('platform');
  });

  it('a short key or one with spaces is refused before any check', async () => {
    const before = provider.seen.length;
    const short = await call('PUT', `${base()}/keys/openai`, { apiKey: 'sk-short' });
    const spaced = await call('PUT', `${base()}/keys/openai`, {
      apiKey: 'sk-has spaces-0123456789',
    });
    expect([short.statusCode, spaced.statusCode]).toEqual([422, 422]);
    expect(provider.seen.length).toBe(before);
  });

  it('editors cannot manage keys and see only the active provider', async () => {
    const put = await call('PUT', `${base()}/keys/openai`, { apiKey: SENTINEL }, editor);
    expect(put.statusCode).toBe(403);
    const state = await stateOf(editor);
    expect(state.canManage).toBe(false);
    expect(state.providers).toBeUndefined();
    const activate = await call('PUT', base(), { active: 'platform' }, editor);
    expect(activate.statusCode).toBe(403);
  });

  it('saves a checked key sealed, shows only its last four characters and makes it active', async () => {
    const saved = await call('PUT', `${base()}/keys/openai`, { apiKey: SENTINEL });
    expect(saved.statusCode).toBe(200);
    expect(saved.body).not.toContain(SENTINEL);
    const result = providerKeyResultSchema.parse(saved.json());
    expect(result.key).toMatchObject({ provider: 'openai', last4: 'WXYZ', status: 'valid' });
    expect(result.key.efforts).toEqual([...AI_EFFORTS]);
    expect(result.check).toMatchObject({ ok: true, routesVerified: true });
    expect(result.state).toMatchObject({ active: 'openai', aiAvailable: true, mode: 'live' });
    // The check used the key against OpenAI's own endpoint.
    expect(provider.seen.at(-1)).toEqual({
      url: 'https://api.openai.com/v1/models',
      authorization: `Bearer ${SENTINEL}`,
    });

    const [row] = await credentials();
    expect(row!.ciphertext.includes(Buffer.from(SENTINEL))).toBe(false);
    expect(row!.endpoint).toBe('https://api.openai.com');
    expect(row!.kekId).toBe('session-v1');
    expect((await stateOf(editor)).active).toBe('openai');
  });

  it('"Save" stores a key without contacting the provider; "Save & test" later marks it valid', async () => {
    const other = await freshOwner();
    const before = provider.seen.length;
    const saved = await call(
      'PUT',
      `${base(other.ws)}/keys/openai`,
      { apiKey: OTHER_KEY, test: false },
      other.cookie,
    );
    expect(saved.statusCode).toBe(200);
    const result = providerKeyResultSchema.parse(saved.json());
    expect(result.check).toBeNull();
    expect(result.key).toMatchObject({ status: 'unchecked', last4: '4321' });
    expect(result.state).toMatchObject({ active: 'openai', aiAvailable: true, mode: 'live' });
    expect(provider.seen.length).toBe(before);
    const tested = providerKeyResultSchema.parse(
      (await call('POST', `${base(other.ws)}/keys/openai/check`, undefined, other.cookie)).json(),
    );
    expect(tested.key.status).toBe('valid');
    expect(tested.check).toMatchObject({ ok: true });
  });

  it('runs a workspace AI job on the pinned key, recorded outside the team budget', async () => {
    const created = await call('POST', '/api/projects', { name: 'Keyed', sample: 'I1' });
    const projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
    const before = provider.seen.length;
    const submitted = await call('POST', '/api/jobs', {
      kind: 'advise',
      projectId,
      idempotencyKey: 'keyed-advise-1',
      input: { kind: 'advise', question: 'How does it scale?' },
    });
    expect(submitted.statusCode).toBe(202);
    const jobId = createJobResponseSchema.parse(submitted.json()).jobId;

    let job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    for (let i = 0; i < 100 && !['succeeded', 'failed'].includes(job.status); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    }
    expect(job.status).toBe('succeeded');

    const chat = provider.seen.slice(before).filter((s) => s.url.endsWith('/chat/completions'));
    expect(chat).toHaveLength(1);
    expect(chat[0]!.authorization).toBe(`Bearer ${SENTINEL}`);

    const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
    const [credential] = await credentials();
    expect(row).toMatchObject({ keySource: 'workspace', credentialId: credential!.id });
    expect(row!.tags.some((tag) => tag.startsWith('fixture:'))).toBe(false);
    const ledger = await t.asSystem((tx) =>
      tx.select().from(budgetLedger).where(eq(budgetLedger.jobId, jobId)),
    );
    expect(ledger.length).toBeGreaterThan(0);
    expect(
      ledger.every((l) => l.keyClass === 'workspace' && l.credentialId === credential!.id),
    ).toBe(true);
    // The team budget does not count it.
    const budget = (await call('GET', '/api/budget')).json() as {
      spentMicroUsd: number;
      reservedMicroUsd: number;
    };
    expect(budget.spentMicroUsd + budget.reservedMicroUsd).toBe(0);
  });

  it("another member of the workspace (an editor) runs AI on the owner's key without ever seeing it", async () => {
    const created = await call(
      'POST',
      '/api/projects',
      { name: 'Editor project', sample: 'I1' },
      editor,
    );
    expect(created.statusCode).toBe(201);
    const projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
    const before = provider.seen.length;
    const submitted = await call(
      'POST',
      '/api/jobs',
      {
        kind: 'advise',
        projectId,
        idempotencyKey: 'editor-advise-1',
        input: { kind: 'advise', question: 'Where is the bottleneck?' },
      },
      editor,
    );
    expect(submitted.statusCode).toBe(202);
    const jobId = createJobResponseSchema.parse(submitted.json()).jobId;
    let job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`, undefined, editor)).json());
    for (let i = 0; i < 100 && !['succeeded', 'failed'].includes(job.status); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`, undefined, editor)).json());
    }
    expect(job.status).toBe('succeeded');
    const chat = provider.seen.slice(before).filter((s) => s.url.endsWith('/chat/completions'));
    expect(chat).toHaveLength(1);
    expect(chat[0]!.authorization).toBe(`Bearer ${SENTINEL}`);
    const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, jobId)));
    expect(row!.keySource).toBe('workspace');
    // The editor's view of the provider never carries the key or its summary.
    const view = await call('GET', base(), undefined, editor);
    expect(view.body).not.toContain(SENTINEL);
    expect(aiProviderStateSchema.parse(view.json())).toMatchObject({
      active: 'openai',
      aiAvailable: true,
      mode: 'live',
      canManage: false,
    });
  });

  it('switching back to the platform AI applies to new jobs; a provider needs a valid key', async () => {
    const platform = await call('PUT', base(), { active: 'platform' });
    expect(platform.statusCode).toBe(200);
    expect(aiProviderStateSchema.parse(platform.json()).active).toBe('platform');
    const back = await call('PUT', base(), { active: 'openai' });
    expect(aiProviderStateSchema.parse(back.json())).toMatchObject({
      active: 'openai',
      mode: 'live',
    });
  });

  it('a key the provider now rejects is marked invalid, and new AI jobs get 409 E_PROVIDER_KEY_REQUIRED', async () => {
    provider.set('reject');
    const checked = await call('POST', `${base()}/keys/openai/check`);
    expect(checked.statusCode).toBe(200);
    const result = providerKeyResultSchema.parse(checked.json());
    expect(result.key.status).toBe('invalid');
    expect(result.check).toMatchObject({ ok: false, reason: 'auth' });
    expect(result.state).toMatchObject({ active: 'openai', aiAvailable: false });

    const created = await call('POST', '/api/projects', { name: 'Refused', sample: 'I1' });
    const projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
    const submitted = await call('POST', '/api/jobs', {
      kind: 'advise',
      projectId,
      idempotencyKey: 'refused-advise-1',
      input: { kind: 'advise', question: 'How does it scale?' },
    });
    expect(submitted.statusCode).toBe(409);
    expect(errorOf(submitted.body).code).toBe('E_PROVIDER_KEY_REQUIRED');
  });

  it('replacing the key keeps its row; removing it destroys it and falls back to the platform', async () => {
    const replaced = providerKeyResultSchema.parse(
      (await call('PUT', `${base()}/keys/openai`, { apiKey: OTHER_KEY })).json(),
    );
    const [row] = await credentials();
    expect(replaced.key).toMatchObject({ id: row!.id, last4: '4321', status: 'valid' });

    const removed = await call('DELETE', `${base()}/keys/openai`);
    expect(removed.statusCode).toBe(204);
    expect(await credentials()).toEqual([]);
    expect((await stateOf()).active).toBe('platform');
    expect((await call('DELETE', `${base()}/keys/openai`)).statusCode).toBe(404);
  });

  it('the sixth key check in ten minutes is refused with 429, per workspace', async () => {
    const other = await freshOwner();
    provider.set('reject');
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push(
        (await call('PUT', `${base(other.ws)}/keys/openai`, { apiKey: SENTINEL }, other.cookie))
          .statusCode,
      );
    }
    expect(codes).toEqual([422, 422, 422, 422, 422, 429]);
    // Another workspace is not slowed by it.
    provider.set('ok');
    const third = await freshOwner();
    const ok = await call(
      'PUT',
      `${base(third.ws)}/keys/openai`,
      { apiKey: SENTINEL },
      third.cookie,
    );
    expect(ok.statusCode).toBe(200);
  });

  it('audits every change with the provider and last four characters only; no key in any log', async () => {
    const events = await t.asSystem((tx) =>
      tx.select().from(auditEvents).where(eq(auditEvents.workspaceId, workspaceId)),
    );
    const actions = events.map((e) => e.action).filter((a) => a.startsWith('ai_provider.'));
    expect(actions).toEqual(
      expect.arrayContaining([
        'ai_provider.key_saved',
        'ai_provider.key_checked',
        'ai_provider.activated',
        'ai_provider.key_removed',
      ]),
    );
    const everything = JSON.stringify(events) + logs.join('\n');
    expect(everything).not.toContain(SENTINEL);
    expect(everything).not.toContain(OTHER_KEY);
  });
});

describe.skipIf(!testDatabaseUrl())('KEY-03 on the VM preview with the Crest gateway', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let owner: string;
  let workspaceId: string;
  const provider = standIn();
  const GATEWAY = 'https://gateway.example.com';
  const CREST_MODELS = [
    ...new Set(
      AI_EFFORTS.flatMap((effort) =>
        Object.values(PRESETS.crest.efforts[effort]).flatMap((route) =>
          [route.primary, route.fallback].filter((m): m is string => Boolean(m)),
        ),
      ),
    ),
  ];

  beforeAll(async () => {
    // The stand-in lists the gateway's models for this suite.
    provider.fetch.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers ?? {});
      provider.seen.push({ url, authorization: headers.get('authorization') });
      if (url.endsWith('/v1/models')) {
        return Response.json({ data: CREST_MODELS.map((id) => ({ id, object: 'model' })) });
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { model: string };
      return Response.json({
        id: 'chatcmpl-crest',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: '{"summary":"Looks fine."}', refusal: null },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
      });
    });
    vi.stubGlobal('fetch', provider.fetch);
    t = await dbTestApp({
      env: testEnv({
        APP_ENV: 'preview',
        APP_ACCESS_CODE: 'a-preview-access-code-0123456789',
        CREST_GATEWAY_URL: GATEWAY,
      }),
      jobs: {
        // The stand-in answers through the plain fetch; the bundled CA is covered by the test below.
        crestCa: null,
        runner: true,
        pipelines: { advise: oneCall },
        timings: { dispatchIntervalMs: 100, sweepIntervalMs: 60_000, traceFlushMs: 50 },
      },
    });
    app = t.app;
    const signed = await signUp(app);
    owner = signed.cookie;
    workspaceId = signed.me.activeWorkspace.workspaceId;
  }, 60_000);
  afterAll(async () => {
    await t?.close();
    vi.unstubAllGlobals();
  });

  const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { cookie: owner } });

  it('offers Crest, checks the key against the gateway and runs a job on it with simulated platform AI', async () => {
    const state = aiProviderStateSchema.parse(
      (await call('GET', `/api/workspaces/${workspaceId}/ai-provider`)).json(),
    );
    expect(state.providers?.find((p) => p.provider === 'crest')?.offered).toBe(true);

    const saved = await call('PUT', `/api/workspaces/${workspaceId}/ai-provider/keys/crest`, {
      apiKey: SENTINEL,
    });
    expect(saved.statusCode).toBe(200);
    expect(provider.seen.at(-1)?.url).toBe(`${GATEWAY}/v1/models`);

    const created = await call('POST', '/api/projects', { name: 'Gateway', sample: 'I1' });
    const projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
    const submitted = await call('POST', '/api/jobs', {
      kind: 'advise',
      projectId,
      idempotencyKey: 'crest-advise-1',
      input: { kind: 'advise', question: 'How does it scale?' },
    });
    expect(submitted.statusCode).toBe(202);
    const jobId = createJobResponseSchema.parse(submitted.json()).jobId;
    let job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    for (let i = 0; i < 100 && !['succeeded', 'failed'].includes(job.status); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    }
    expect(job.status).toBe('succeeded');
    const chat = provider.seen.filter((s) => s.url === `${GATEWAY}/v1/chat/completions`);
    expect(chat).toHaveLength(1);
    expect(chat[0]!.authorization).toBe(`Bearer ${SENTINEL}`);
  });

  it('a job whose key was removed after admission stops with E_PROVIDER_KEY_REVOKED, with no other call', async () => {
    // Pin a job, then remove the key before the runner opens it.
    const created = await call('POST', '/api/projects', { name: 'Revoked', sample: 'I1' });
    const projectId = createProjectResponseSchema.parse(created.json()).project.projectId;
    const [credential] = await t.asSystem((tx) =>
      tx.select().from(providerCredentials).where(eq(providerCredentials.workspaceId, workspaceId)),
    );
    const jobId = 'job_revokedjob23456a';
    const before = provider.seen.length;
    await t.asSystem((tx) =>
      tx.delete(providerCredentials).where(eq(providerCredentials.id, credential!.id)),
    );
    const submitted = await call('POST', '/api/jobs', {
      kind: 'advise',
      projectId,
      idempotencyKey: 'revoked-advise-1',
      input: { kind: 'advise', question: 'How does it scale?' },
    });
    // The workspace still has Crest active with no key: admission refuses it.
    expect(submitted.statusCode).toBe(409);
    // A job pinned before the removal (written directly) stops at its run.
    await t.asSystem((tx) =>
      tx.insert(jobs).values({
        id: jobId,
        projectId,
        kind: 'advise',
        status: 'queued',
        input: { kind: 'advise', question: 'How does it scale?' },
        inputHash: 'revoked',
        idempotencyKey: 'revoked-direct-1',
        remaining: { llmCalls: 4, repairs: 0, searchEvaluations: 0 },
        keySource: 'workspace',
        credentialId: credential!.id,
      }),
    );
    let job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    for (let i = 0; i < 100 && !['succeeded', 'failed'].includes(job.status); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
    }
    expect(job).toMatchObject({ status: 'failed', error: { code: 'E_PROVIDER_KEY_REVOKED' } });
    expect(provider.seen.length).toBe(before);
  });
});

describe.skipIf(!testDatabaseUrl())('D-50 the committed Crest gateway CA', () => {
  it('a Crest key check trusts infra/certs/crest-gateway-ca.pem; an OpenAI check does not', async () => {
    const t = await dbTestApp({
      env: testEnv({ CREST_GATEWAY_URL: 'https://gateway.example.com' }),
    });
    try {
      const signed = await signUp(t.app);
      const ws = signed.me.activeWorkspace.workspaceId;
      const seen: string[][] = [];
      const keys = createProviderKeys(
        {
          env: testEnv({ CREST_GATEWAY_URL: 'https://gateway.example.com' }),
          db: t.db,
          ai: simulatedAiStatus,
        } as unknown as ModuleContext,
        {
          check: async (config) => {
            seen.push(config.caFiles);
            return { ok: false, latencyMs: 1, reason: 'connect', status: null, code: null };
          },
        },
      );
      for (const provider of ['crest', 'openai'] as const) {
        await keys
          .save({ workspaceId: ws, userId: signed.me.user.userId, provider, apiKey: SENTINEL })
          .catch(() => undefined);
      }
      expect(seen[0]).toContain(paths.crestCa);
      expect(seen[1]).not.toContain(paths.crestCa);
      expect(existsSync(paths.crestCa)).toBe(true);
    } finally {
      await t.close();
    }
  });
});

describe.skipIf(!testDatabaseUrl())(
  'D-50 adding PROVIDER_KEYS_KEK later keeps saved keys readable',
  () => {
    it('a key sealed before PROVIDER_KEYS_KEK existed still opens after it is added; new keys use the new KEK', async () => {
      const t = await dbTestApp();
      try {
        const signed = await signUp(t.app);
        const ws = signed.me.activeWorkspace.workspaceId;
        const userId = signed.me.user.userId;
        const seenKeys: string[] = [];
        const ok = async (config: { apiKey: string }) => {
          seenKeys.push(config.apiKey);
          return {
            ok: true as const,
            latencyMs: 1,
            models: OPENAI_MODELS,
            verified: true,
            missing: [],
            routes: PRESETS.openai.efforts,
            available: [...AI_EFFORTS],
          };
        };
        const ctxWith = (overrides: NodeJS.ProcessEnv) =>
          ({
            env: testEnv(overrides),
            db: t.db,
            ai: simulatedAiStatus,
          }) as unknown as ModuleContext;

        // Before: no PROVIDER_KEYS_KEK, so the key is sealed under the SESSION_SECRET-derived KEK.
        const before = createProviderKeys(ctxWith({}), { check: ok });
        const saved = await before.save({
          workspaceId: ws,
          userId,
          provider: 'openai',
          apiKey: SENTINEL,
        });
        expect(saved.row.kekId).toBe('session-v1');

        // After the deploy adds PROVIDER_KEYS_KEK: the old row still opens (the check receives the key)...
        const kek = Buffer.alloc(32, 9).toString('base64');
        const after = createProviderKeys(ctxWith({ PROVIDER_KEYS_KEK: kek }), { check: ok });
        const rechecked = await after.recheck({ workspaceId: ws, userId, provider: 'openai' });
        expect(rechecked.check).toMatchObject({ ok: true });
        expect(seenKeys.at(-1)).toBe(SENTINEL);
        expect((await after.transportFor({ workspaceId: ws, credentialId: saved.row.id })).ok).toBe(
          true,
        );

        // ...and a key saved now is sealed under the new KEK.
        const resaved = await after.save({
          workspaceId: ws,
          userId,
          provider: 'openai',
          apiKey: OTHER_KEY,
        });
        expect(resaved.row.kekId).toBe('env-1');
      } finally {
        await t.close();
      }
    });
  },
);
