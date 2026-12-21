import { describe, expect, it } from 'vitest';
import { RequirementSpec } from '@systemcraft/domain';
import {
  budgetState,
  createDirectTransport,
  createLlmClient,
  liveSetup,
  loadLlmConfig,
  LlmConfigError,
  loadRatesCard,
  OUTPUT_CAPS,
  parseModelRoutes,
  reservationFits,
  routeFor,
  sdkBaseUrl,
  TASK_PROFILES,
  type ChatClient,
  type ClientOptions,
  type HeadersLike,
} from '../src/index.js';
import {
  InMemoryBudgetLedger,
  InMemoryLlmCache,
  InMemoryLlmSpans,
  InMemoryPromptStore,
} from '../src/test-support/index.js';
import rates from '../config/rates.json' with { type: 'json' };
import openaiRates from '../config/rates.openai.json' with { type: 'json' };

const ORIGIN = 'https://gateway.example.test';
const ROUTES = JSON.stringify({ extract: { primary: 'm-fast', fallback: null } });
const DIRECT = {
  LLM_TRANSPORT: 'direct',
  LLM_BASE_URL: ORIGIN,
  LLM_API_KEY: 'test-key',
  MODEL_ROUTES: ROUTES,
  LLM_BUDGET_USD: '10',
};
const OPENAI_ROUTES = JSON.stringify({ extract: { primary: 'gpt-4.1-mini', fallback: null } });
const OPENAI = {
  APP_ENV: 'local',
  LLM_TRANSPORT: 'direct',
  LLM_PROVIDER: 'openai',
  OPENAI_API_KEY: 'sk-test-openai-key',
  OPENAI_MODEL_ROUTES: OPENAI_ROUTES,
};

describe('startup validation (E3-D1-02)', () => {
  it('accepts fixture on local and preview, and nothing else on preview', () => {
    expect(loadLlmConfig({ APP_ENV: 'local', LLM_TRANSPORT: 'fixture' })).toEqual({
      transport: 'fixture',
      appEnv: 'local',
    });
    expect(
      loadLlmConfig({ APP_ENV: 'preview', LLM_TRANSPORT: 'fixture', LLM_BUDGET_USD: '10' }),
    ).toEqual({ transport: 'fixture', appEnv: 'preview' });
    expect(() => loadLlmConfig({ APP_ENV: 'preview', LLM_TRANSPORT: 'direct' })).toThrow(
      LlmConfigError,
    );
  });

  it('rejects any gateway variable on local and preview', () => {
    for (const name of [
      'LLM_BASE_URL',
      'LLM_API_KEY',
      'LLM_API_KEY_DEMO',
      'MODEL_ROUTES',
      'NODE_EXTRA_CA_CERTS',
    ]) {
      expect(() =>
        loadLlmConfig({ APP_ENV: 'local', LLM_TRANSPORT: 'fixture', [name]: 'x' }),
      ).toThrow(`${name} must be absent`);
    }
  });

  it('accepts the gateway (LLM_PROVIDER=crest, the default) only on spike and crest with every gateway variable', () => {
    expect(loadLlmConfig({ APP_ENV: 'crest', ...DIRECT })).toMatchObject({
      transport: 'direct',
      provider: 'crest',
      baseUrl: ORIGIN,
      apiKeyDemo: null,
      routes: { extract: { primary: 'm-fast' } },
    });
    expect(loadLlmConfig({ APP_ENV: 'spike', ...DIRECT })).toMatchObject({
      transport: 'direct',
      appEnv: 'spike',
    });
    for (const name of ['LLM_BASE_URL', 'LLM_API_KEY', 'MODEL_ROUTES', 'LLM_BUDGET_USD'] as const) {
      const env: Record<string, string | undefined> = {
        APP_ENV: 'crest',
        ...DIRECT,
        [name]: undefined,
      };
      expect(() => loadLlmConfig(env)).toThrow(`${name} is required`);
    }
    expect(() => loadLlmConfig({ APP_ENV: 'crest', ...DIRECT, LLM_TRANSPORT: 'fixture' })).toThrow(
      'LLM_TRANSPORT must be direct',
    );
  });

  it('rejects a base URL with a path or /v1, a budget other than 10 and malformed routes', () => {
    expect(() =>
      loadLlmConfig({ APP_ENV: 'crest', ...DIRECT, LLM_BASE_URL: `${ORIGIN}/v1` }),
    ).toThrow('HTTPS origin');
    expect(() => loadLlmConfig({ APP_ENV: 'crest', ...DIRECT, LLM_BUDGET_USD: '20' })).toThrow(
      'exactly 10',
    );
    expect(() =>
      loadLlmConfig({ APP_ENV: 'crest', ...DIRECT, MODEL_ROUTES: '{"extrakt":{}}' }),
    ).toThrow('MODEL_ROUTES');
  });

  it('LLM_PROVIDER=openai calls the OpenAI API with your own key, on local only', () => {
    expect(loadLlmConfig(OPENAI)).toEqual({
      transport: 'direct',
      provider: 'openai',
      appEnv: 'local',
      baseUrl: 'https://api.openai.com',
      apiKey: 'sk-test-openai-key',
      apiKeyDemo: null,
      routes: { extract: { primary: 'gpt-4.1-mini', fallback: null } },
      budgetUsd: 10,
    });
    // The key may stay in .env while fixtures run: only LLM_TRANSPORT decides whether a call is made.
    expect(loadLlmConfig({ ...OPENAI, LLM_TRANSPORT: 'fixture' })).toEqual({
      transport: 'fixture',
      appEnv: 'local',
    });
    expect(() => loadLlmConfig({ ...OPENAI, LLM_PROVIDER: undefined })).toThrow(
      'needs LLM_PROVIDER=openai',
    );
    expect(() => loadLlmConfig({ ...OPENAI, OPENAI_API_KEY: undefined })).toThrow(
      'OPENAI_API_KEY is required',
    );
    expect(() => loadLlmConfig({ ...OPENAI, OPENAI_MODEL_ROUTES: '[]' })).toThrow(
      'OPENAI_MODEL_ROUTES must',
    );
    expect(() => loadLlmConfig({ ...OPENAI, LLM_PROVIDER: 'gemini' })).toThrow(
      'LLM_PROVIDER must be crest or openai',
    );
  });

  it('keeps the gateway on approved hosts and OpenAI off preview, the probe and T1', () => {
    expect(() => loadLlmConfig({ ...OPENAI, LLM_PROVIDER: 'crest' })).toThrow(
      'approved Crest host',
    );
    expect(() => loadLlmConfig({ ...OPENAI, LLM_API_KEY: 'team-key' })).toThrow(
      'LLM_API_KEY must be absent',
    );
    for (const name of ['OPENAI_API_KEY', 'OPENAI_MODEL_ROUTES', 'LLM_PROVIDER']) {
      expect(() =>
        loadLlmConfig({ APP_ENV: 'preview', LLM_TRANSPORT: 'fixture', [name]: 'openai' }),
      ).toThrow(`${name} must be absent when APP_ENV=preview`);
    }
    for (const appEnv of ['spike', 'crest']) {
      expect(() => loadLlmConfig({ APP_ENV: appEnv, ...DIRECT, LLM_PROVIDER: 'openai' })).toThrow(
        'LLM_PROVIDER=openai is for local testing',
      );
      expect(() => loadLlmConfig({ APP_ENV: appEnv, ...DIRECT, OPENAI_API_KEY: 'sk-x' })).toThrow(
        'OPENAI_API_KEY must be absent',
      );
    }
  });

  it('never prints a value in a violation', () => {
    try {
      loadLlmConfig({ APP_ENV: 'local', LLM_TRANSPORT: 'fixture', LLM_API_KEY: 'secret-value' });
    } catch (error) {
      expect(String(error)).not.toContain('secret-value');
    }
    try {
      loadLlmConfig({ APP_ENV: 'preview', LLM_TRANSPORT: 'fixture', OPENAI_API_KEY: 'sk-secret' });
    } catch (error) {
      expect(String(error)).not.toContain('sk-secret');
    }
  });
});

describe('routes and output caps (A§2.2, A§10.2)', () => {
  it('maps tasks to the four profiles and adopts the output caps exactly', () => {
    expect(TASK_PROFILES).toMatchObject({
      extract: 'fast',
      advisor_plan: 'fast',
      topology: 'design',
      architect_moves: 'design',
      report: 'explain',
      review: 'critic',
    });
    expect(OUTPUT_CAPS).toEqual({
      extract: 800,
      advisor_plan: 300,
      topology: 2000,
      architect_moves: 600,
      advisor_answer: 1500,
      draft_explain: 1500,
      architect_explain: 1500,
      report: 1500,
      review: 1500,
    });
  });

  it('parses MODEL_ROUTES; a null primary or an absent task is unavailable', () => {
    const parsed = parseModelRoutes(
      JSON.stringify({
        extract: { primary: 'm-fast', fallback: 'm-alt' },
        review: { primary: null, fallback: null },
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(routeFor(parsed.routes, 'extract')).toEqual({ primary: 'm-fast', fallback: 'm-alt' });
    expect(routeFor(parsed.routes, 'review')).toBeNull();
    expect(routeFor(parsed.routes, 'topology')).toBeNull();
    expect(parseModelRoutes('{"review":{"primary":null,"fallback":"m-alt"}}').ok).toBe(false);
  });
});

describe('rates card (config/rates.json)', () => {
  it('loads with null rates and bounds and no hard caps, so every paid call is held', () => {
    const card = loadRatesCard(rates);
    expect(card.hardCaps).toBeNull();
    expect(
      Object.values(card.models).every(
        (model) => model.rate === null && model.billingBound === null,
      ),
    ).toBe(true);
  });
});

describe('OpenAI rates card (config/rates.openai.json)', () => {
  it("prices every model at OpenAI's published rate with a one-attempt bound it serves itself", () => {
    const card = loadRatesCard(openaiRates);
    expect(card.hardCaps).toBeNull();
    expect(card.proxyHeaders?.omittedAttemptCountsMeanZero).toBe(true);
    for (const [model, entry] of Object.entries(card.models)) {
      expect(entry.rate?.source, model).toContain('developers.openai.com/api/docs/pricing');
      expect(entry.billingBound, model).toMatchObject({ maxAttempts: 1, servedBy: [model] });
    }
  });
});

describe('budget lines (A§10.2)', () => {
  it('warns at 60%, keeps the last 15% for demo-tagged calls and never exceeds $10', () => {
    expect(
      [5_999_999, 6_000_000, 8_500_000, 10_000_000].map((spent) => budgetState(spent)),
    ).toEqual(['ok', 'warn', 'demo_only', 'blocked']);
    expect(reservationFits(8_000_000, 500_000, null)).toBe(true);
    expect(reservationFits(8_000_000, 500_001, null)).toBe(false);
    expect(reservationFits(8_000_000, 2_000_000, 'demo')).toBe(true);
    expect(reservationFits(8_000_000, 2_000_001, 'demo')).toBe(false);
  });

  it('delayed charge (errata 2026-12-19): a later row stays unknown while an earlier one was unresolved', async () => {
    const ledger = new InMemoryBudgetLedger();
    const meta = {
      spanId: null,
      costSource: null,
      proxyCallId: null,
      attemptedRetries: 0,
      attemptedFallbacks: 0,
      maxAttempts: null,
    };
    const reservation = {
      jobId: null,
      attempt: null,
      task: 'extract',
      model: 'm-fast',
      tag: null,
      keyClass: 'main',
    } as const;
    const a = await ledger.reserve({
      ...reservation,
      microUsd: 20_000,
      keySpendBeforeMicroUsd: 1_000_000,
    });
    if (!a.ok) throw new Error('A was not reserved');
    await ledger.settle(a.reservationId, null, { ...meta, gatewayKeySpendMicroUsd: 1_000_000 });
    const b = await ledger.reserve({
      ...reservation,
      microUsd: 80_000,
      keySpendBeforeMicroUsd: 1_000_000,
    });
    if (!b.ok) throw new Error('B was not reserved');
    await ledger.settle(b.reservationId, null, { ...meta, gatewayKeySpendMicroUsd: 1_010_000 });
    expect(ledger.rows.map((row) => row.status)).toEqual(['unknown', 'unknown']);
    expect(ledger.committedMicroUsd()).toBe(100_000);
    ledger.resolve(a.reservationId, 10_000);
    expect(ledger.committedMicroUsd()).toBe(90_000);
    ledger.resolve(b.reservationId, 70_000);
    expect(ledger.committedMicroUsd()).toBe(80_000);
  });

  it('a positive spend change within the reservation settles when every earlier row was already resolved', async () => {
    const ledger = new InMemoryBudgetLedger();
    const meta = {
      spanId: null,
      costSource: null,
      proxyCallId: null,
      attemptedRetries: 0,
      attemptedFallbacks: 0,
      maxAttempts: null,
    };
    const c = await ledger.reserve({
      jobId: null,
      attempt: null,
      task: 'extract',
      model: 'm-fast',
      tag: null,
      keyClass: 'main',
      microUsd: 50_000,
      keySpendBeforeMicroUsd: 2_000_000,
    });
    if (!c.ok) throw new Error('C was not reserved');
    await ledger.settle(c.reservationId, null, { ...meta, gatewayKeySpendMicroUsd: 2_030_000 });
    expect(ledger.rows[0]).toMatchObject({ status: 'settled', costMicroUsd: 30_000 });
  });

  it.todo(
    'no call ID: gateway_keys marks the key serialised and two server processes send paid calls one after the other under the advisory lock; killing the holder lets the other proceed (needs E4-D3-03 PostgreSQL ledger and gateway_keys)',
  );
  it.todo(
    'delayed charge across processes: rows from two server processes on one key keep their reservations until the organisers’ log resolves them (needs E4-D3-03 PostgreSQL ledger)',
  );
});

describe('direct transport (no network: the SDK client is injected)', () => {
  function headers(values: Record<string, string>): HeadersLike {
    return { get: (name) => values[name.toLowerCase()] ?? null };
  }

  it('builds the SDK base URL as the origin plus /v1 exactly once, with SDK retries disabled', async () => {
    const created: ClientOptions[] = [];
    const bodies: unknown[] = [];
    const client: ChatClient = {
      complete: (body) => {
        bodies.push(body);
        return Promise.resolve({
          data: {
            choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          },
          headers: headers({
            'x-litellm-call-id': 'abc',
            'x-litellm-attempted-retries': '0',
            'x-litellm-attempted-fallbacks': '0',
            'x-litellm-response-cost': '0.0001',
          }),
        });
      },
    };
    const transport = createDirectTransport({
      baseUrl: ORIGIN,
      apiKey: 'test-key',
      apiKeyDemo: null,
      timeoutMs: 1_000,
      strictSchema: () => true,
      temperature: () => 0,
      createClient: (options) => {
        created.push(options);
        return client;
      },
    });
    expect(created).toEqual([
      { baseURL: `${ORIGIN}/v1`, apiKey: 'test-key', maxRetries: 0, timeout: 1_000 },
    ]);
    const url = `${created[0]?.baseURL}/chat/completions`;
    expect(url.split('/v1').length - 1).toBe(1);
    expect(() => sdkBaseUrl(`${ORIGIN}/v1`)).toThrow();

    const prepared = transport.prepare({
      task: 'extract',
      model: 'm-fast',
      messages: [{ role: 'user', content: 'hi' }],
      schemaName: 'RequirementSpec',
      jsonSchema: { type: 'object' },
      outputCap: 800,
      promptVersion: 'extract@v1',
      tags: [],
      keyClass: 'main',
    });
    expect(prepared.requestBytes).toBe(new TextEncoder().encode(prepared.body).length);
    const outcome = await prepared.send(new AbortController().signal);
    expect(bodies[0]).toMatchObject({
      model: 'm-fast',
      max_tokens: 800,
      temperature: 0,
      response_format: { type: 'json_schema', json_schema: { strict: true } },
    });
    expect(JSON.stringify(bodies[0])).toBe(prepared.body);
    expect(outcome).toMatchObject({
      kind: 'completion',
      usage: { inputTokens: 10, outputTokens: 5 },
      proxy: { callId: 'abc', attemptedRetries: 0, responseCostUsd: '0.0001' },
    });
  });

  it('uses JSON-only mode where strict schemas are unsupported, and maps refusal, budget and 429 errors', async () => {
    const failures: unknown[] = [
      { status: 400, type: 'budget_exceeded', message: 'Budget has been exceeded' },
      { status: 429, headers: headers({ 'retry-after': '2' }), message: 'rate limited' },
    ];
    let call = 0;
    const transport = createDirectTransport({
      baseUrl: ORIGIN,
      apiKey: 'test-key',
      apiKeyDemo: null,
      timeoutMs: 1_000,
      strictSchema: () => false,
      temperature: () => null,
      createClient: () => ({
        complete: (body) => {
          call += 1;
          if (call === 1) {
            expect(body.response_format).toEqual({ type: 'json_object' });
            expect(body).not.toHaveProperty('temperature');
            return Promise.resolve({
              data: {
                choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'no' } }],
              },
              headers: headers({}),
            });
          }
          return Promise.reject(failures[call - 2]);
        },
      }),
    });
    const request = {
      task: 'extract',
      model: 'm-fast',
      messages: [],
      schemaName: 'RequirementSpec',
      jsonSchema: {},
      outputCap: 800,
      promptVersion: 'extract@v1',
      tags: [],
      keyClass: 'main',
    } as const;
    const signal = new AbortController().signal;
    expect(await transport.prepare(request).send(signal)).toMatchObject({ kind: 'refusal' });
    expect(await transport.prepare(request).send(signal)).toMatchObject({
      kind: 'error',
      code: 'E_BUDGET_BLOCKED',
      retryable: false,
    });
    expect(await transport.prepare(request).send(signal)).toMatchObject({
      kind: 'error',
      code: 'E_GATEWAY_UNAVAILABLE',
      retryable: true,
      retryAfterMs: 2_000,
    });
  });
});

describe('provider switch (LLM_PROVIDER, liveSetup)', () => {
  const SPEC: RequirementSpec = {
    domain: 'flash_sale',
    summary: 'Flash-sale checkout',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  };

  function fakeOpenAi(
    bodies: unknown[],
    options: ClientOptions[],
  ): (o: ClientOptions) => ChatClient {
    return (created) => {
      options.push(created);
      return {
        complete: (body) => {
          bodies.push(body);
          return Promise.resolve({
            data: {
              choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(SPEC) } }],
              usage: { prompt_tokens: 1_000, completion_tokens: 200 },
            },
            headers: { get: () => null },
          });
        },
      };
    };
  }

  it('OpenAI gets its own origin, key, routes and rates, and the output cap as max_completion_tokens', () => {
    const config = loadLlmConfig(OPENAI);
    if (config.transport !== 'direct') throw new Error('expected a live configuration');
    const options: ClientOptions[] = [];
    const setup = liveSetup(config, { createClient: fakeOpenAi([], options) });
    expect(options).toEqual([
      {
        baseURL: 'https://api.openai.com/v1',
        apiKey: 'sk-test-openai-key',
        maxRetries: 0,
        timeout: 30_000,
      },
    ]);
    expect(setup.routes).toEqual({ extract: { primary: 'gpt-4.1-mini', fallback: null } });
    expect(setup.rates.version).toBe('rates-openai-2026-12-21');
    expect(setup.demoKey).toBe(false);
    const request = {
      task: 'extract' as const,
      model: 'gpt-4.1-mini',
      messages: [{ role: 'user' as const, content: 'hi' }],
      schemaName: 'RequirementSpec',
      jsonSchema: {},
      outputCap: 800,
      promptVersion: 'extract@v1',
      tags: [],
      keyClass: 'main' as const,
    };
    expect(JSON.parse(setup.transport.prepare(request).body)).toMatchObject({
      max_completion_tokens: 800,
      response_format: { type: 'json_object' },
    });
    const crest = loadLlmConfig({ APP_ENV: 'crest', ...DIRECT });
    if (crest.transport !== 'direct') throw new Error('expected a live configuration');
    const gateway = liveSetup(crest, { createClient: fakeOpenAi([], []) });
    expect(gateway.rates.version).toBe('rates-v0');
    expect(
      JSON.parse(gateway.transport.prepare({ ...request, model: 'm-fast' }).body),
    ).toMatchObject({ max_tokens: 800 });
  });

  it('settles an OpenAI call from its usage at the published rate, with no proxy headers', async () => {
    const config = loadLlmConfig(OPENAI);
    if (config.transport !== 'direct') throw new Error('expected a live configuration');
    const bodies: unknown[] = [];
    const setup = liveSetup(config, { createClient: fakeOpenAi(bodies, []) });
    const ledger = new InMemoryBudgetLedger();
    const client = createLlmClient({
      environment: 'local',
      scope: { projectId: 'prj_aaaaaaaaaaaaaaaa', jobId: null, attempt: null },
      transport: setup.transport,
      routes: setup.routes,
      rates: setup.rates,
      ledger,
      spans: new InMemoryLlmSpans(),
      prompts: new InMemoryPromptStore(),
      cache: new InMemoryLlmCache(),
    });
    const result = await client.call({
      task: 'extract',
      schema: RequirementSpec,
      promptVersion: 'extract@v1',
      retrievalManifest: null,
      projectId: 'prj_aaaaaaaaaaaaaaaa',
      contextHash: 'a'.repeat(64),
      tags: ['cli'],
      messages: [{ role: 'user', content: 'Flash-sale checkout at 2,000 RPS. Answer in JSON.' }],
    });
    expect(result).toMatchObject({ status: 'ok', origin: 'live', value: SPEC });
    // 1,000 input tokens × $0.40/M + 200 output tokens × $1.60/M = $0.00072 = 720 micro-USD.
    expect(result.costMicroUsd).toBe(720);
    expect(ledger.rows.map((row) => [row.status, row.meta?.costSource])).toEqual([
      ['settled', 'usage_rates'],
    ]);
    expect(bodies).toHaveLength(1);
  });

  it('treats OpenAI insufficient_quota as a final budget block, never retried', async () => {
    const transport = createDirectTransport({
      baseUrl: 'https://api.openai.com',
      apiKey: 'sk-test',
      apiKeyDemo: null,
      timeoutMs: 1_000,
      strictSchema: () => false,
      temperature: () => null,
      tokenLimitParam: 'max_completion_tokens',
      createClient: () => ({
        complete: () =>
          Promise.reject({ status: 429, code: 'insufficient_quota', message: 'quota' }),
      }),
    });
    const prepared = transport.prepare({
      task: 'extract',
      model: 'gpt-4.1-mini',
      messages: [],
      schemaName: 'RequirementSpec',
      jsonSchema: {},
      outputCap: 800,
      promptVersion: 'extract@v1',
      tags: [],
      keyClass: 'main',
    });
    expect(await prepared.send(new AbortController().signal)).toMatchObject({
      kind: 'error',
      code: 'E_BUDGET_BLOCKED',
      retryable: false,
    });
  });
});
