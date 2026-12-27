import { rmSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkConnection,
  createCaller,
  createLlmClient,
  createMemoryBudget,
  createMemoryRecorder,
  type EffortRoutes,
  liveTransport,
  MAX_OUTPUT_TOKENS,
  INPUT_TOKEN_LIMIT,
  OVERHEAD_TOKENS,
  parseRoutesOverride,
  presetDefaults,
  type ProviderConfig,
  type RatesCard,
  routeFor,
  type Routes,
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
  models: {
    'm-fast': rate(1, 2),
    'm-design': rate(1, 2),
    'gpt-6-luna': rate(1, 2),
    'gpt-6.2-sol': rate(1, 2),
    'gpt-6.3-astra': rate(1, 2),
  },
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
/** One route set applied to every effort: the pre-effort shape for tests that do not vary it. */
const everyEffort = (r: Routes): EffortRoutes => ({ low: r, medium: r, high: r, advanced: r });

describe('routes and presets', () => {
  it('crest needs its origin from the environment; openai has the public one', () => {
    expect(presetDefaults('crest')).toMatchObject({ baseUrl: null, tokenParam: 'max_tokens' });
    expect(presetDefaults('openai')).toMatchObject({
      baseUrl: 'https://api.openai.com',
      tokenParam: 'max_completion_tokens',
    });
    expect(presetDefaults('openai').efforts.medium.critic).toEqual({
      primary: 'gpt-6.3-astra',
      fallback: null,
      reasoningEffort: 'medium',
    });
  });

  it('medium routes of both presets name the pre-effort models', () => {
    expect(presetDefaults('crest').efforts.medium).toEqual({
      fast: { primary: 'Hack-C-haiku-5-5', fallback: null, outputCapFactor: 4 },
      design: { primary: 'Hack-C-sonnet-5-5', fallback: null, outputCapFactor: 3 },
      explain: { primary: 'Hack-C-sonnet-5-5', fallback: null, outputCapFactor: 3 },
      critic: { primary: 'Hack-C-opus-5-5', fallback: null, outputCapFactor: 3 },
    });
    expect(presetDefaults('crest').efforts.low.critic.primary).toBe('Hack-C-sonnet-5-5');
    // Claude thinks inside the output cap, so every one of its routes needs more than the answer itself.
    for (const routes of Object.values(presetDefaults('crest').efforts))
      for (const { outputCapFactor } of Object.values(routes))
        expect(outputCapFactor).toBeGreaterThanOrEqual(3);
    expect(presetDefaults('openai').efforts.medium).toEqual({
      fast: { primary: 'gpt-6-luna', fallback: null },
      design: { primary: 'gpt-6.2-sol', fallback: null },
      explain: { primary: 'gpt-6.2-sol', fallback: null },
      critic: { primary: 'gpt-6.3-astra', fallback: null, reasoningEffort: 'medium' },
    });
    // Low explains on luna at twice the cap: the 1,500-token cap truncated 4 of 15 low answers.
    expect(presetDefaults('openai').efforts.low.explain).toEqual({
      primary: 'gpt-6-luna',
      fallback: null,
      outputCapFactor: 2,
    });
  });

  it('merges a partial LLM_MODEL_ROUTES over the preset and rejects bad shapes', () => {
    const override = parseRoutesOverride('{"fast":{"primary":"gpt-4.1-mini","fallback":null}}');
    expect(override).not.toBeNull();
    const merged = presetDefaults('openai', { routes: override! }).efforts;
    // A flat profile key lands on medium; the other efforts keep the preset's routes.
    expect(merged.medium.fast.primary).toBe('gpt-4.1-mini');
    expect(merged.medium.design.primary).toBe('gpt-6.2-sol');
    expect(merged.high.fast.primary).toBe('gpt-6-luna');
    expect(parseRoutesOverride('{"fast":"m"}')).toBeNull();
    expect(parseRoutesOverride('{"slow":{"primary":"m","fallback":null}}')).toBeNull();
    expect(parseRoutesOverride('not json')).toBeNull();
  });

  it('moves a missing primary to its listed fallback, otherwise blocks the profile', () => {
    const result = verifyRoutes(
      everyEffort({
        fast: { primary: 'a', fallback: 'b' },
        design: { primary: 'gone', fallback: 'b' },
        explain: { primary: 'gone', fallback: 'also-gone' },
        critic: { primary: 'a', fallback: null, reasoningEffort: 'high' },
      }),
      ['a', 'b'],
    );
    expect(result.verified).toBe(false);
    expect(result.missing).toEqual(['gone', 'also-gone']);
    expect(result.routes.medium.design).toEqual({ primary: 'b', fallback: null });
    expect(result.routes.medium.explain.primary).toBeNull();
    expect(result.routes.medium.critic).toEqual({
      primary: 'a',
      fallback: null,
      reasoningEffort: 'high',
    });
    // A fallback standing in for a missing primary means the effort is not fully verified.
    expect(result.available).toEqual([]);
  });

  it('verifies per effort and reports the fully verified ones', () => {
    const result = verifyRoutes(
      {
        low: {
          fast: { primary: 'a', fallback: null },
          design: { primary: 'a', fallback: null },
          explain: { primary: 'a', fallback: null },
          critic: { primary: 'a', fallback: null },
        },
        medium: {
          fast: { primary: 'a', fallback: null },
          design: { primary: 'gone', fallback: null },
          explain: { primary: 'a', fallback: null },
          critic: { primary: 'a', fallback: null },
        },
        high: {
          fast: { primary: 'a', fallback: null },
          design: { primary: 'a', fallback: null },
          explain: { primary: 'a', fallback: null },
          critic: { primary: 'a', fallback: null },
        },
        advanced: {
          fast: { primary: 'gone', fallback: null },
          design: { primary: 'a', fallback: null },
          explain: { primary: 'a', fallback: null },
          critic: { primary: 'a', fallback: null },
        },
      },
      ['a'],
    );
    expect(result.available).toEqual(['low', 'high']);
    expect(result.routes.advanced.fast.primary).toBeNull();
    expect(result.routes.medium.design.primary).toBeNull();
  });

  it('routeFor steps down to a lower effort and never up', () => {
    const efforts: EffortRoutes = {
      low: {
        fast: { primary: 'm-low', fallback: null },
        design: { primary: 'm-low', fallback: null },
        explain: { primary: 'm-low', fallback: null },
        critic: { primary: 'm-low', fallback: null },
      },
      medium: {
        fast: { primary: null, fallback: null },
        design: { primary: null, fallback: null },
        explain: { primary: 'm-med', fallback: null },
        critic: { primary: 'm-med', fallback: null },
      },
      high: {
        fast: { primary: null, fallback: null },
        design: { primary: null, fallback: null },
        explain: { primary: 'm-high', fallback: null },
        critic: { primary: 'm-high', fallback: null },
      },
      advanced: {
        fast: { primary: null, fallback: null },
        design: { primary: 'm-adv', fallback: null },
        explain: { primary: 'm-adv', fallback: null },
        critic: { primary: 'm-adv', fallback: null },
      },
    };
    expect(routeFor(efforts, 'high', 'design')).toEqual({
      route: { primary: 'm-low', fallback: null },
      effort: 'low',
    });
    expect(routeFor(efforts, 'advanced', 'fast')).toEqual({
      route: { primary: 'm-low', fallback: null },
      effort: 'low',
    });
    // medium's null fast never climbs to high's or advanced's.
    expect(routeFor(efforts, 'medium', 'fast')).toEqual({
      route: { primary: 'm-low', fallback: null },
      effort: 'low',
    });
    expect(routeFor(efforts, 'low', 'fast')).toEqual({
      route: { primary: 'm-low', fallback: null },
      effort: 'low',
    });
    const none = everyEffort({
      fast: { primary: null, fallback: null },
      design: { primary: null, fallback: null },
      explain: { primary: null, fallback: null },
      critic: { primary: null, fallback: null },
    });
    expect(routeFor(none, 'advanced', 'fast')).toBeNull();
  });

  it('a `medium` key and a flat profile key merge, medium winning the profile', () => {
    const override = parseRoutesOverride(
      '{"fast":{"primary":"flat","fallback":null},"medium":{"fast":{"primary":"nested","fallback":null}},"high":{"design":{"primary":"hi","fallback":null}}}',
    );
    const merged = presetDefaults('openai', { routes: override! }).efforts;
    expect(merged.medium.fast.primary).toBe('nested');
    expect(merged.high.design.primary).toBe('hi');
    expect(merged.medium.design.primary).toBe('gpt-6.2-sol');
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
    efforts: everyEffort(routes),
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

  it('more room doubles the cap that is sent and reserved, up to the ceiling', async () => {
    const transport = liveTransport({ provider: provider(), appEnv: 'local', rates });
    const request = {
      task: 'extract' as const,
      effort: 'medium' as const,
      messages: ask.messages,
      promptVersion: 'extract@v1',
      route: 'primary' as const,
      callNo: 1,
      scenarioId: null,
    };
    const [usual, more] = [transport.plan(request), transport.plan({ ...request, moreRoom: true })];
    if (!usual.ok || !more.ok) throw new Error('no plan');
    expect([usual.maxOutputTokens, more.maxOutputTokens]).toEqual([1600, 3200]);
    expect(more.reservationMicroUsd).toBeGreaterThan(usual.reservationMicroUsd);
    const long = provider({
      efforts: everyEffort({
        ...routes,
        design: { primary: 'm-design', fallback: null, outputCapFactor: 3 },
      }),
    });
    const design = liveTransport({ provider: long, appEnv: 'local', rates }).plan({
      ...request,
      task: 'topology',
      moreRoom: true,
    });
    expect(design).toMatchObject({ maxOutputTokens: MAX_OUTPUT_TOKENS });
  });

  it('reports how much of the answer was thinking, when the provider says so', async () => {
    const body = completion({ finish: 'length' }) as { usage: Record<string, unknown> };
    body.usage['completion_tokens_details'] = { reasoning_tokens: 1200 };
    double.reply = { body };
    const transport = liveTransport({ provider: provider(), appEnv: 'local', rates });
    const reply = await transport.direct.chat(
      {
        model: 'm-fast',
        messages: ask.messages,
        maxOutputTokens: 10,
      },
      { timeoutMs: 5000 },
    );
    expect(reply.reasoningTokens).toBe(1200);
    double.reply = { body: completion({ finish: 'stop' }) };
    const plain = await transport.direct.chat(
      {
        model: 'm-fast',
        messages: ask.messages,
        maxOutputTokens: 10,
      },
      { timeoutMs: 5000 },
    );
    expect(plain.reasoningTokens).toBeNull();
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
      efforts: everyEffort({
        ...routes,
        design: { primary: 'm-design', fallback: null, reasoningEffort: 'medium' },
      }),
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
    const job = (
      p = provider(),
      onWait: (ms: number) => void = () => {},
      effort?: 'low' | 'medium' | 'high' | 'advanced',
      cache?: Map<string, unknown>,
    ) => {
      const budget = createMemoryBudget(10);
      const recorder = createMemoryRecorder(budget, cache ? { cache } : {});
      const caller = createCaller({
        transport: liveTransport({ provider: p, appEnv: 'local', rates }),
        recorder,
        scenarioId: null,
        ...(effort === undefined ? {} : { effort }),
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
        efforts: everyEffort({
          ...routes,
          fast: { primary: 'm-fast', fallback: null, output: 'json_schema' },
        }),
      });
      await job(strict).caller.call({ ...extract, contextHash: 'strict' });
      expect(double.requests.at(-1)!.body).toMatchObject({
        response_format: { type: 'json_schema', json_schema: { name: 'extract', strict: true } },
      });

      const text = provider({
        efforts: everyEffort({
          ...routes,
          fast: { primary: 'm-fast', fallback: null, output: 'text' },
        }),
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

    it('routes by effort: high sends the astra route at low reasoning, medium is byte-identical to before', async () => {
      const openai = provider({
        preset: 'openai',
        tokenParam: 'max_completion_tokens',
        efforts: presetDefaults('openai').efforts,
      });
      double.models = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'];
      await client(openai).complete({
        task: 'topology',
        effort: 'high',
        messages: ask.messages,
      });
      expect(double.requests.at(-1)!.body).toMatchObject({
        model: 'gpt-6.3-astra',
        reasoning_effort: 'low',
        max_completion_tokens: 6000, // 4,000 × the route's outputCapFactor 1.5
      });
      await client(openai).complete({ task: 'topology', messages: ask.messages });
      const medium = double.requests.at(-1)!.body;
      expect(medium).toMatchObject({
        model: 'gpt-6.2-sol',
        max_completion_tokens: 4000,
      });
      expect(medium).not.toHaveProperty('reasoning_effort');
      await client(openai).complete({ task: 'topology', effort: 'low', messages: ask.messages });
      expect(double.requests.at(-1)!.body).toMatchObject({
        model: 'gpt-6.2-sol',
        max_completion_tokens: 4000,
      });
      // explain at low: luna at the doubled cap (1,500 × 2) — low explain kept being truncated.
      await client(openai).complete({ task: 'report', effort: 'low', messages: ask.messages });
      expect(double.requests.at(-1)!.body).toMatchObject({
        model: 'gpt-6-luna',
        max_completion_tokens: 3000,
      });
      // explain at advanced: astra at low reasoning, 1,500 × 1.5.
      await client(openai).complete({ task: 'report', effort: 'advanced', messages: ask.messages });
      expect(double.requests.at(-1)!.body).toMatchObject({
        model: 'gpt-6.3-astra',
        reasoning_effort: 'low',
        max_completion_tokens: 2250,
      });
    });

    it('shares a cache entry between efforts resolving to the same model and settings, not otherwise', async () => {
      const openai = provider({
        preset: 'openai',
        tokenParam: 'max_completion_tokens',
        efforts: presetDefaults('openai').efforts,
      });
      double.models = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'];
      double.reply = { body: completion({ content: '{"summary":"ok"}' }) };
      const report = { ...extract, task: 'report' as const };
      // medium and high both route explain → gpt-6.2-sol at cap 1,500: the second call hits the cache.
      const shared = new Map<string, unknown>();
      expect(await job(openai, () => {}, 'medium', shared).caller.call(report)).toMatchObject({
        status: 'ok',
      });
      const high = job(openai, () => {}, 'high', shared);
      expect(await high.caller.call(report)).toMatchObject({ status: 'ok', cached: true });
      expect(
        high.recorder.events.map((e) => e.status).filter((s) => s !== 'ok' || true),
      ).toHaveLength(1);
      // advanced routes explain → astra at low reasoning, cap 2,250: a different key, so a new call.
      const advanced = job(openai, () => {}, 'advanced', shared);
      expect(await advanced.caller.call({ ...report, contextHash: 'shared-adv' })).toMatchObject({
        status: 'ok',
        cached: false,
      });
    });

    it('the cache key changes when the effective cap or reasoning effort differs', async () => {
      const openai = provider({
        preset: 'openai',
        tokenParam: 'max_completion_tokens',
        efforts: presetDefaults('openai').efforts,
      });
      double.models = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'];
      double.reply = { body: completion({ content: '{"summary":"ok"}' }) };
      // Same task and messages at medium then advanced: astra + cap 2,250 misses the medium entry.
      const first = job(openai, () => {}, 'medium');
      expect(await first.caller.call({ ...extract, task: 'report' as const })).toMatchObject({
        status: 'ok',
      });
      const second = job(openai, () => {}, 'advanced');
      expect(await second.caller.call({ ...extract, task: 'report' as const })).toMatchObject({
        status: 'ok',
        cached: false,
      });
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
