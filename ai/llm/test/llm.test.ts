import { rmSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkConnection,
  createCaller,
  createLlmClient,
  createMemoryBudget,
  createMemoryRecorder,
  liveTransport,
  INPUT_TOKEN_LIMIT,
  OVERHEAD_TOKENS,
  parseRoutesOverride,
  presetDefaults,
  type ProviderConfig,
  type RatesCard,
  verifyRoutes,
} from '../src/index.js';
import {
  completion,
  type Double,
  hasOpenssl,
  makeCertificates,
  SENTINEL_KEY,
  startDouble,
} from './endpoint-double.js';

const rate = (input: number, output: number) => ({
  rate: {
    inputUsdPerMTok: input,
    outputUsdPerMTok: output,
    source: 'test',
    confirmedAt: '2026-12-23',
  },
  billingBound: null,
});
const rates: RatesCard = {
  version: 'test',
  estimateOverheadTokens: 2048,
  models: { 'm-fast': rate(1, 2), 'm-design': rate(1, 2) },
  hardCaps: null,
  proxyHeaders: null,
  appCap: null,
};
const routes = {
  fast: { primary: 'm-fast', fallback: null },
  design: { primary: 'm-design', fallback: null },
  explain: { primary: null, fallback: null },
  critic: { primary: 'm-unrated', fallback: null },
};

describe('routes and presets', () => {
  it('crest needs its origin from the environment; openai has the public one', () => {
    expect(presetDefaults('crest')).toMatchObject({ baseUrl: null, tokenParam: 'max_tokens' });
    expect(presetDefaults('openai')).toMatchObject({
      baseUrl: 'https://api.openai.com',
      tokenParam: 'max_completion_tokens',
    });
    expect(presetDefaults('openai').routes.critic).toEqual({
      primary: 'gpt-6.3-astra',
      fallback: null,
      reasoningEffort: 'medium',
    });
  });

  it('merges a partial LLM_MODEL_ROUTES over the preset and rejects bad shapes', () => {
    const override = parseRoutesOverride('{"fast":{"primary":"gpt-4.1-mini","fallback":null}}');
    expect(override).not.toBeNull();
    const merged = presetDefaults('openai', { routes: override! }).routes;
    expect(merged.fast.primary).toBe('gpt-4.1-mini');
    expect(merged.design.primary).toBe('gpt-6.2-sol');
    expect(parseRoutesOverride('{"fast":"m"}')).toBeNull();
    expect(parseRoutesOverride('{"slow":{"primary":"m","fallback":null}}')).toBeNull();
    expect(parseRoutesOverride('not json')).toBeNull();
  });

  it('moves a missing primary to its listed fallback, otherwise blocks the profile', () => {
    const result = verifyRoutes(
      {
        fast: { primary: 'a', fallback: 'b' },
        design: { primary: 'gone', fallback: 'b' },
        explain: { primary: 'gone', fallback: 'also-gone' },
        critic: { primary: 'a', fallback: null, reasoningEffort: 'high' },
      },
      ['a', 'b'],
    );
    expect(result.verified).toBe(false);
    expect(result.missing).toEqual(['gone', 'also-gone']);
    expect(result.routes.design).toEqual({ primary: 'b', fallback: null });
    expect(result.routes.explain.primary).toBeNull();
    expect(result.routes.critic).toEqual({ primary: 'a', fallback: null, reasoningEffort: 'high' });
  });
});

describe('budget', () => {
  it('never lets reservations pass the cap and keeps unknown costs at the reservation', () => {
    const budget = createMemoryBudget(0.000_01); // 10 µUSD
    const first = budget.reserve(6);
    expect(first).not.toBeNull();
    expect(budget.reserve(6)).toBeNull(); // concurrent second attempt: exactly one fits
    budget.settle(first!, 2);
    expect(budget.summary().committedMicroUsd).toBe(2);
    const second = budget.reserve(8);
    budget.settle(second!, null);
    expect(budget.summary()).toMatchObject({ committedMicroUsd: 10, openReservations: 0 });
    expect(budget.reserve(1)).toBeNull();
  });
});

describe.skipIf(!hasOpenssl())('against an HTTPS endpoint double', () => {
  let tls: ReturnType<typeof makeCertificates>;
  let double: Double;
  const provider = (overrides: Partial<ProviderConfig> = {}): ProviderConfig => ({
    preset: 'crest',
    baseUrl: double.origin,
    apiKey: SENTINEL_KEY,
    tokenParam: 'max_tokens',
    routes,
    caFiles: [tls.caFile],
    checkTimeoutMs: 5000,
    requestTimeoutMs: 5000,
    ...overrides,
  });
  const client = (p = provider(), budget = createMemoryBudget(10)) =>
    createLlmClient({ provider: p, budget, rates, appEnv: 'local' });
  const ask = { task: 'extract' as const, messages: [{ role: 'user' as const, content: 'ping' }] };

  beforeAll(async () => {
    tls = makeCertificates();
    double = await startDouble(tls);
  });
  afterAll(async () => {
    await double.close();
    rmSync(tls.dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    double.requests.length = 0;
    double.reply = null;
    double.models = ['m-fast', 'm-design'];
  });

  it.each([
    ['max_tokens', 'max_completion_tokens'],
    ['max_completion_tokens', 'max_tokens'],
  ] as const)('switches provider by configuration only (%s)', async (param, other) => {
    const p = provider({ tokenParam: param });
    const check = await checkConnection(p);
    expect(check).toMatchObject({ ok: true, models: ['m-design', 'm-fast'] });
    const result = await client(p).complete(ask);
    expect(result).toMatchObject({ status: 'ok', text: 'pong', model: 'm-fast' });
    const call = double.requests.at(-1)!;
    expect(call.path).toBe('/v1/chat/completions'); // exactly one /v1
    expect(call.body).toMatchObject({ model: 'm-fast', [param]: 1600 });
    expect(call.body).not.toHaveProperty(other);
  });

  it('reports unverified routes when a routed model is not listed', async () => {
    double.models = ['m-fast'];
    const check = await checkConnection(provider());
    expect(check).toMatchObject({ ok: true, verified: false });
    expect(check.ok && check.missing).toEqual(['m-design', 'm-unrated']);
  });

  it('trusts the extra CA on top of the system roots, and fails with tls without it', async () => {
    expect(await checkConnection(provider({ caFiles: [] }))).toMatchObject({
      ok: false,
      reason: 'tls',
    });
    expect(await checkConnection(provider({ caFiles: ['/nope/ca.pem'] }))).toMatchObject({
      ok: false,
      reason: 'config',
    });
  });

  it('classifies a rejected key as auth and never keeps the provider message or key', async () => {
    const check = await checkConnection(provider({ apiKey: `${SENTINEL_KEY}-wrong` }));
    expect(check).toMatchObject({
      ok: false,
      reason: 'auth',
      status: 401,
      code: 'invalid_api_key',
    });
    const result = await client(provider({ apiKey: `${SENTINEL_KEY}-wrong` })).complete(ask);
    expect(result).toMatchObject({ status: 'error', code: 'E_GATEWAY_UNAVAILABLE' });
    expect(JSON.stringify([check, result])).not.toContain('sk-sentinel');
  });

  it('classifies a closed port as connect', async () => {
    const check = await checkConnection(provider({ baseUrl: 'https://127.0.0.1:1' }));
    expect(check).toMatchObject({ ok: false, reason: 'connect' });
  });

  it('settles at the proxy cost header, else usage × rate, else keeps the reservation', async () => {
    const budget = createMemoryBudget(10);
    double.reply = {
      headers: { 'x-litellm-response-cost': '0.0000125', 'x-litellm-model-group': 'grp' },
    };
    expect(await client(provider(), budget).complete(ask)).toMatchObject({
      costSource: 'proxy',
      costMicroUsd: 13,
      servedModel: 'grp',
    });
    double.reply = null; // 12 in × $1/M + 3 out × $2/M = 18 µUSD
    expect(await client(provider(), budget).complete(ask)).toMatchObject({
      costSource: 'usage_rates',
      costMicroUsd: 18,
    });
    double.reply = { body: completion({ usage: null }) };
    const unknown = await client(provider(), budget).complete(ask);
    expect(unknown).toMatchObject({ costSource: 'unknown' });
    expect(unknown.status === 'ok' && unknown.costMicroUsd).toBe(
      unknown.status === 'ok' && unknown.reservationMicroUsd,
    );
    expect(budget.summary().committedMicroUsd).toBe(
      13 + 18 + (unknown.status === 'ok' ? unknown.reservationMicroUsd : 0),
    );
  });

  it('reserves bytes + overhead input and the full output cap, rounded up', async () => {
    const result = await client().complete(ask);
    const body = JSON.stringify(double.requests.at(-1)!.body);
    const bound = Buffer.byteLength(body) + OVERHEAD_TOKENS;
    expect(result.status === 'ok' && result.reservationMicroUsd).toBe(
      Math.ceil((bound * 1_000_000 + 1600 * 2_000_000) / 1_000_000),
    );
  });

  it('surfaces truncation and refusal separately', async () => {
    double.reply = { body: completion({ finish: 'length' }) };
    expect(await client().complete(ask)).toMatchObject({
      status: 'incomplete',
      code: 'E_INCOMPLETE_RESPONSE',
    });
    double.reply = { body: completion({ content: null, refusal: 'no' }) };
    expect(await client().complete(ask)).toMatchObject({ status: 'refused', code: 'E_REFUSED' });
  });

  it('blocks before any request: context limit, budget, unrated model, unrouted profile', async () => {
    const huge = {
      ...ask,
      messages: [{ role: 'user' as const, content: 'x'.repeat(INPUT_TOKEN_LIMIT) }],
    };
    expect(await client().complete(huge)).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
    expect(await client(provider(), createMemoryBudget(0.000_1)).complete(ask)).toMatchObject({
      status: 'blocked',
      code: 'E_BUDGET_BLOCKED',
    });
    expect(await client().complete({ ...ask, task: 'review' })).toMatchObject({
      status: 'blocked',
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(await client().complete({ ...ask, task: 'report' })).toMatchObject({
      status: 'blocked',
      code: 'E_ROUTE_UNAVAILABLE',
    });
    expect(double.requests).toHaveLength(0);
  });

  it('keeps the reservation when the transport fails', async () => {
    const budget = createMemoryBudget(10);
    double.reply = { status: 503, body: { error: { message: 'down' } } };
    const result = await client(provider(), budget).complete(ask);
    expect(result).toMatchObject({ status: 'error', failure: { reason: 'http', status: 503 } });
    expect(budget.summary().committedMicroUsd).toBe(
      result.status === 'error' ? result.reservationMicroUsd : -1,
    );
  });

  it('sends reasoning effort only when the route sets it', async () => {
    const p = provider({
      routes: {
        ...routes,
        design: { primary: 'm-design', fallback: null, reasoningEffort: 'medium' },
      },
    });
    await client(p).complete({ ...ask, task: 'topology' });
    expect(double.requests.at(-1)!.body).toMatchObject({
      reasoning_effort: 'medium',
      max_tokens: 4000,
    });
    await client(p).complete(ask);
    expect(double.requests.at(-1)!.body).not.toHaveProperty('reasoning_effort');
  });

  describe('the call chain on the live transport', () => {
    const review = z.strictObject({ summary: z.string() });
    const job = (p = provider(), onWait: (ms: number) => void = () => {}) => {
      const budget = createMemoryBudget(10);
      const recorder = createMemoryRecorder(budget);
      const caller = createCaller({
        transport: liveTransport({ provider: p, appEnv: 'local', rates }),
        recorder,
        scenarioId: null,
        sleep: async (ms) => onWait(ms),
      });
      return { caller, recorder, budget };
    };
    const extract = {
      task: 'extract' as const,
      schema: review,
      projectId: 'prj_aaaaaaaaaaaaaaaa',
      contextHash: 'c',
      promptVersion: 'extract@v1',
      messages: [{ role: 'user' as const, content: 'Answer in JSON.' }],
    };

    it('asks for JSON-only output by default, strict JSON Schema when the route supports it, none for text', async () => {
      double.reply = { body: completion({ content: '{"summary":"ok"}' }) };
      expect(await job().caller.call(extract)).toMatchObject({
        status: 'ok',
        value: { summary: 'ok' },
      });
      expect(double.requests.at(-1)!.body).toMatchObject({
        response_format: { type: 'json_object' },
      });

      const strict = provider({
        routes: { ...routes, fast: { primary: 'm-fast', fallback: null, output: 'json_schema' } },
      });
      await job(strict).caller.call({ ...extract, contextHash: 'strict' });
      expect(double.requests.at(-1)!.body).toMatchObject({
        response_format: { type: 'json_schema', json_schema: { name: 'extract', strict: true } },
      });

      const text = provider({
        routes: { ...routes, fast: { primary: 'm-fast', fallback: null, output: 'text' } },
      });
      await job(text).caller.call({ ...extract, contextHash: 'text' });
      expect(double.requests.at(-1)!.body).not.toHaveProperty('response_format');
    });

    it('retries a 429 after its Retry-After, settling each attempt separately', async () => {
      const waits: number[] = [];
      const { caller, budget, recorder } = job(provider(), (ms) => {
        waits.push(ms);
        // The second attempt is answered normally.
        double.reply = { body: completion({ content: '{"summary":"ok"}' }) };
      });
      double.reply = {
        status: 429,
        headers: { 'retry-after': '2' },
        body: { error: { message: 'slow down' } },
      };
      expect(await caller.call(extract)).toMatchObject({ status: 'ok' });
      expect(waits).toEqual([2000]);
      expect(double.requests).toHaveLength(2);
      expect(recorder.events.map((e) => e.status)).toEqual(['error', 'ok']);
      expect(budget.summary().openReservations).toBe(0);
      expect(JSON.stringify(recorder.spans)).not.toContain('sk-sentinel');
    });

    it('a proxy budget refusal ends blocked with E_BUDGET_BLOCKED and is never retried', async () => {
      const { caller, budget } = job();
      double.reply = {
        status: 400,
        body: {
          error: { message: 'Budget has been exceeded', type: 'budget_exceeded', code: '400' },
        },
      };
      expect(await caller.call(extract)).toMatchObject({
        status: 'blocked',
        code: 'E_BUDGET_BLOCKED',
      });
      expect(double.requests).toHaveLength(1);
      expect(budget.summary()).toMatchObject({ committedMicroUsd: 0, openReservations: 0 });
    });
  });
});
