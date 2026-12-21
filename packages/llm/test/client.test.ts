import { describe, expect, it } from 'vitest';
import { RequirementSpec, type LLMRequest, type RatesCard, type TaskId } from '@systemcraft/domain';
import {
  boundReservationMicroUsd,
  createFixtureTransport,
  createLlmClient,
  loadRatesCard,
  NO_PROXY_HEADERS,
  usdToMicroUsd,
  utf8Bytes,
  type LlmClientDeps,
  type ProxyHeaders,
  type TokenCounter,
  type Transport,
  type TransportOutcome,
  type TransportRequest,
} from '../src/index.js';
import {
  InMemoryBudgetLedger,
  InMemoryLlmCache,
  InMemoryLlmSpans,
  InMemoryPromptStore,
} from '../src/test-support/index.js';

const PROJECT = 'prj_aaaaaaaaaaaaaaaa';
const MODEL = 'm-fast';
const FALLBACK = 'm-fallback';
const SPEC: RequirementSpec = {
  domain: 'flash_sale',
  summary: 'Flash-sale checkout',
  capabilities: [],
  stated: [],
  unmapped: [],
  assumptions: [],
};
const RATE = {
  inputUsdPerMTok: '3.00',
  outputUsdPerMTok: '15.00',
  source: 'organisers',
  confirmedAt: '2026-12-20',
};
const BOUND = {
  overheadTokens: 2048,
  maxAttempts: 1,
  servedBy: [MODEL] as [string],
  source: 'organisers',
  confirmedAt: '2026-12-20',
};

type CardOptions = {
  rate?: boolean;
  bound?: Partial<typeof BOUND> | null;
  hardCaps?: RatesCard['hardCaps'];
  proxyHeaders?: boolean;
};

function card(options: CardOptions = {}): RatesCard {
  const entry = {
    rate: options.rate === false ? null : RATE,
    billingBound: options.bound === null ? null : { ...BOUND, ...options.bound },
  };
  return loadRatesCard({
    version: 'test',
    estimateOverheadTokens: 2048,
    models: { [MODEL]: entry, [FALLBACK]: entry },
    hardCaps: options.hardCaps ?? null,
    proxyHeaders:
      options.proxyHeaders === true
        ? { omittedAttemptCountsMeanZero: true, source: 'organisers', confirmedAt: '2026-12-20' }
        : null,
  });
}

function headers(overrides: Partial<ProxyHeaders> = {}): ProxyHeaders {
  return {
    ...NO_PROXY_HEADERS,
    callId: 'call-1',
    attemptedRetries: 0,
    attemptedFallbacks: 0,
    modelGroup: MODEL,
    ...overrides,
  };
}

function ok(proxy: ProxyHeaders = headers()): TransportOutcome {
  return {
    kind: 'completion',
    content: JSON.stringify(SPEC),
    finish: 'stop',
    usage: { inputTokens: 1_000, outputTokens: 200 },
    proxy,
  };
}

const transportError: TransportOutcome = {
  kind: 'error',
  code: 'E_GATEWAY_UNAVAILABLE',
  retryable: true,
  retryAfterMs: null,
  proxy: NO_PROXY_HEADERS,
};

/** A live-transport double: records every request it is asked to send and answers from the script. */
function fakeTransport(
  script: (n: number, request: TransportRequest) => TransportOutcome | Promise<TransportOutcome>,
): Transport & { sent: TransportRequest[] } {
  const sent: TransportRequest[] = [];
  return {
    origin: 'live',
    sent,
    revision: ({ model }) => `live:${model}`,
    prepare(request) {
      const body = JSON.stringify({ model: request.model, messages: request.messages });
      return {
        body,
        requestBytes: utf8Bytes(body),
        send: async () => {
          sent.push(request);
          return script(sent.length, request);
        },
      };
    },
  };
}

function counter(tokens: number | ((body: string) => number), model = MODEL): TokenCounter {
  return {
    model,
    countInputTokens: (body) => (typeof tokens === 'number' ? tokens : tokens(body)),
  };
}

function setup(overrides: Partial<LlmClientDeps> & { transport: Transport }) {
  const ledger =
    (overrides.ledger as InMemoryBudgetLedger | undefined) ?? new InMemoryBudgetLedger();
  const spans = new InMemoryLlmSpans();
  const prompts = new InMemoryPromptStore();
  const cache = new InMemoryLlmCache();
  const estimates: (number | null)[] = [];
  const client = createLlmClient({
    environment: 'test',
    scope: { projectId: PROJECT, jobId: 'job_aaaaaaaaaaaaaaaa', attempt: 1 },
    routes: { extract: { primary: MODEL, fallback: FALLBACK } },
    rates: card(),
    ledger,
    spans,
    prompts,
    cache,
    tokenCounters: [counter(1_000), counter(1_000, FALLBACK)],
    sleep: () => Promise.resolve(),
    recordEstimate: ({ microUsd }) => estimates.push(microUsd),
    ...overrides,
  });
  return { client, ledger, spans, prompts, cache, estimates };
}

function request(
  content = 'Flash sale at 2,000 RPS',
  task: TaskId = 'extract',
): LLMRequest<RequirementSpec> {
  return {
    task,
    schema: RequirementSpec,
    promptVersion: 'extract@v1',
    retrievalManifest: null,
    projectId: PROJECT,
    contextHash: 'context',
    messages: [
      { role: 'system', content: 'Extract the requirement.' },
      { role: 'user', content },
    ],
  };
}

describe('LLMClient results (E3-D1-02)', () => {
  it('returns the parsed value of a complete answer with its usage and the settled cost', async () => {
    const transport = fakeTransport(() => ok(headers({ responseCostUsd: '0.006' })));
    const { client, ledger } = setup({ transport });
    const result = await client.call(request());
    expect(result).toMatchObject({
      status: 'ok',
      value: SPEC,
      origin: 'live',
      attempt: 1,
      costMicroUsd: 6_000,
    });
    expect(ledger.rows.map((row) => row.status)).toEqual(['settled']);
  });

  it('surfaces refusal, truncation and schema-invalid output as refused, incomplete and invalid', async () => {
    const outcomes: TransportOutcome[] = [
      { kind: 'refusal', usage: null, proxy: headers() },
      {
        kind: 'completion',
        content: '{"domain":"flash_',
        finish: 'length',
        usage: null,
        proxy: headers(),
      },
      {
        kind: 'completion',
        content: '{"domain":"flash_sale","rps":2000}',
        finish: 'stop',
        usage: null,
        proxy: headers(),
      },
    ];
    const results = [];
    for (const outcome of outcomes) {
      const { client } = setup({ transport: fakeTransport(() => outcome) });
      results.push(await client.call(request()));
    }
    expect(results.map((result) => [result.status, 'code' in result ? result.code : null])).toEqual(
      [
        ['refused', 'E_REFUSED'],
        ['incomplete', 'E_INCOMPLETE_RESPONSE'],
        ['invalid', 'E_SCHEMA_INVALID'],
      ],
    );
  });

  it('blocks a task whose profile has no qualified primary with E_ROUTE_UNAVAILABLE', async () => {
    const transport = fakeTransport(() => ok());
    const { client } = setup({ transport, routes: { extract: { primary: null, fallback: null } } });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_ROUTE_UNAVAILABLE',
    });
    expect(transport.sent).toHaveLength(0);
  });

  it('serves an identical second call from the exact cache without a reservation', async () => {
    const transport = fakeTransport(() => ok());
    const { client, ledger } = setup({ transport });
    await client.call(request());
    const second = await client.call(request());
    expect(second).toMatchObject({ status: 'ok', cached: true, costMicroUsd: 0 });
    expect(transport.sent).toHaveLength(1);
    expect(ledger.rows).toHaveLength(1);
  });

  it('opens the attempt span with its ledger ID before the transport call and stores the prompt record', async () => {
    const { client, spans, prompts, ledger } = setup({ transport: fakeTransport(() => ok()) });
    await client.call(request('key sk-abcdefghijklmnop in text'));
    expect(spans.spans[0]?.open.ledgerId).toBe(ledger.rows[0]?.reservationId);
    expect(spans.spans[0]?.llm).toMatchObject({
      promptRef: prompts.records[0]?.promptRef,
      cacheHit: false,
    });
    expect(prompts.records[0]?.redactedMessages[1]?.text).toBe('key [REDACTED] in text');
  });
});

describe('budget guard (E3-D1-02, T-16)', () => {
  it('a reservation that would exceed the cap returns blocked without a transport call', async () => {
    const ledger = new InMemoryBudgetLedger(10_000);
    const transport = fakeTransport(() => ok());
    const { client } = setup({ transport, ledger });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_BUDGET_BLOCKED',
    });
    expect(transport.sent).toHaveLength(0);
  });

  it('unknown rates: a null rate and no confirmed organiser cap hold the attempt with E_RATES_UNCONFIRMED', async () => {
    const transport = fakeTransport(() => ok());
    const { client, ledger } = setup({ transport, rates: card({ rate: false, bound: null }) });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(transport.sent).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
  });

  it('confirmed prices without a bound: blocked E_RATES_UNCONFIRMED and only the estimate is recorded', async () => {
    const transport = fakeTransport(() => ok());
    const { client, ledger, estimates } = setup({ transport, rates: card({ bound: null }) });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(transport.sent).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
    expect(estimates).toHaveLength(1);
    expect(estimates[0]).toBeGreaterThan(0);
  });

  it('concurrent calls: two attempts that together exceed the headroom make exactly one reservation', async () => {
    let finish: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const transport = fakeTransport(async () => {
      await gate;
      return ok();
    });
    const single = boundReservationMicroUsd({
      attempts: 1,
      requestBytes: utf8Bytes(JSON.stringify({ model: MODEL, messages: request('a').messages })),
      overheadTokens: 2048,
      outputCap: 800,
      inputRate: '3.00',
      outputRate: '15.00',
    });
    const ledger = new InMemoryBudgetLedger(Math.ceil((single * 1.5) / 0.85));
    const { client } = setup({ transport, ledger });
    const first = client.call(request('a'));
    const second = client.call(request('b'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish();
    const results = await Promise.all([first, second]);
    expect(results.map((result) => result.status).sort()).toEqual(['blocked', 'ok']);
    expect(ledger.rows).toHaveLength(1);
    expect(transport.sent).toHaveLength(1);
  });

  it('retry at the last reservation: the failed attempt keeps its reservation and the retry is blocked, never sent', async () => {
    const transport = fakeTransport(() => transportError);
    const single = boundReservationMicroUsd({
      attempts: 1,
      requestBytes: utf8Bytes(JSON.stringify({ model: MODEL, messages: request().messages })),
      overheadTokens: 2048,
      outputCap: 800,
      inputRate: '3.00',
      outputRate: '15.00',
    });
    const ledger = new InMemoryBudgetLedger(Math.ceil((single * 1.5) / 0.85));
    const { client } = setup({ transport, ledger });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_BUDGET_BLOCKED',
      attempt: 2,
    });
    expect(transport.sent).toHaveLength(1);
    expect(ledger.rows.map((row) => row.status)).toEqual(['unknown']);
    expect(ledger.committedMicroUsd()).toBe(single);
  });

  it('retries transport errors at most twice, the second retry on the fallback route', async () => {
    const transport = fakeTransport(() => transportError);
    const { client, ledger } = setup({ transport });
    expect(await client.call(request())).toMatchObject({
      status: 'error',
      code: 'E_GATEWAY_UNAVAILABLE',
      attempt: 3,
    });
    expect(transport.sent.map((sent) => sent.model)).toEqual([MODEL, MODEL, FALLBACK]);
    expect(ledger.rows).toHaveLength(3);
  });

  it('proxy retries: maxAttempts 3 reserves three single-attempt bounds and settles by the attempt headers', async () => {
    const answers = [
      ok(headers({ attemptedRetries: 1, responseCostUsd: '0.001', callId: 'call-retried' })),
      ok(headers({ responseCostUsd: '0.002' })),
      ok(headers({ attemptedRetries: 3, responseCostUsd: '0.001' })),
    ];
    const transport = fakeTransport((n) => answers[n - 1] ?? ok());
    const { client, ledger } = setup({ transport, rates: card({ bound: { maxAttempts: 3 } }) });
    await client.call(request('one'));
    const bytes = utf8Bytes(JSON.stringify({ model: MODEL, messages: request('one').messages }));
    const single = boundReservationMicroUsd({
      attempts: 1,
      requestBytes: bytes,
      overheadTokens: 2048,
      outputCap: 800,
      inputRate: '3.00',
      outputRate: '15.00',
    });
    expect(ledger.rows[0]?.reservation.microUsd).toBe(
      boundReservationMicroUsd({
        attempts: 3,
        requestBytes: bytes,
        overheadTokens: 2048,
        outputCap: 800,
        inputRate: '3.00',
        outputRate: '15.00',
      }),
    );
    expect(ledger.rows[0]?.reservation.microUsd).toBeLessThanOrEqual(3 * single);
    expect(ledger.rows[0]).toMatchObject({
      status: 'unknown',
      costMicroUsd: 1_000,
      meta: { proxyCallId: 'call-retried', attemptedRetries: 1 },
    });
    expect(ledger.committedMicroUsd()).toBe(ledger.rows[0]?.reservation.microUsd);

    await client.call(request('two'));
    expect(ledger.rows[1]).toMatchObject({ status: 'settled', costMicroUsd: 2_000 });

    await client.call(request('three'));
    expect(ledger.rows[2]?.status).toBe('exceeded');
    expect(await client.call(request('four'))).toMatchObject({
      status: 'blocked',
      code: 'E_BOUND_EXCEEDED',
    });
    expect(transport.sent).toHaveLength(3);
  });

  it('omitted attempt headers settle unknown at the reservation and the span records attemptedRetries null', async () => {
    const omitted = ok(
      headers({ attemptedRetries: null, attemptedFallbacks: null, responseCostUsd: '0.002' }),
    );
    const { client, ledger, spans } = setup({ transport: fakeTransport(() => omitted) });
    await client.call(request());
    expect(ledger.rows[0]?.status).toBe('unknown');
    expect(spans.spans[0]?.llm).toMatchObject({ attemptedRetries: null, attemptedFallbacks: null });

    const confirmed = setup({
      transport: fakeTransport(() => omitted),
      rates: card({ proxyHeaders: true }),
    });
    await confirmed.client.call(request());
    expect(confirmed.ledger.rows[0]).toMatchObject({ status: 'settled', costMicroUsd: 2_000 });
  });

  it('settles from usage × confirmed rates, rounded up, when the cost header is absent', async () => {
    const { client, ledger } = setup({ transport: fakeTransport(() => ok(headers())) });
    await client.call(request());
    // 1,000 × $3.00 + 200 × $15.00 per million tokens = 6,000 µUSD; the source is recorded.
    expect(ledger.rows[0]).toMatchObject({
      status: 'settled',
      costMicroUsd: 6_000,
      meta: { costSource: 'usage_rates' },
    });
  });

  describe('hard-cap authorisation', () => {
    const perClass: RatesCard['hardCaps'] = {
      mode: 'per_class',
      probeUsd: '1.00',
      nonDemoUsd: '7.50',
      demoUsd: '1.50',
      failClosed: true,
      source: 'organisers',
      confirmedAt: '2026-12-20',
    };

    it('per_class caps without a billing bound send the call and reserve its estimate', async () => {
      const transport = fakeTransport(() => ok());
      const { client, ledger } = setup({
        transport,
        rates: card({ bound: null, hardCaps: perClass }),
      });
      expect(await client.call(request())).toMatchObject({ status: 'ok' });
      const bytes = utf8Bytes(JSON.stringify({ model: MODEL, messages: request().messages }));
      expect(ledger.rows[0]?.reservation.microUsd).toBe(
        boundReservationMicroUsd({
          attempts: 1,
          requestBytes: bytes,
          overheadTokens: 2048,
          outputCap: 800,
          inputRate: '3.00',
          outputRate: '15.00',
        }),
      );
    });

    it('a single_key cap above the class headroom holds the call', async () => {
      const singleKey: RatesCard['hardCaps'] = {
        mode: 'single_key',
        capUsd: '10.00',
        failClosed: true,
        source: 'organisers',
        confirmedAt: '2026-12-20',
      };
      const transport = fakeTransport(() => ok());
      const { client, ledger } = setup({
        transport,
        rates: card({ bound: null, hardCaps: singleKey }),
      });
      expect(await client.call(request())).toMatchObject({
        status: 'blocked',
        code: 'E_RATES_UNCONFIRMED',
      });
      expect(transport.sent).toHaveLength(0);
      expect(ledger.rows).toHaveLength(0);
    });

    it('a model without a sourced rate is held even under hard caps', async () => {
      const transport = fakeTransport(() => ok());
      const { client } = setup({
        transport,
        rates: card({ rate: false, bound: null, hardCaps: perClass }),
      });
      expect(await client.call(request())).toMatchObject({
        status: 'blocked',
        code: 'E_RATES_UNCONFIRMED',
      });
      expect(transport.sent).toHaveLength(0);
    });

    it('a card whose hardCaps lacks failClosed: true fails to load', () => {
      expect(() =>
        loadRatesCard({
          version: 'test',
          estimateOverheadTokens: 2048,
          models: {},
          hardCaps: { ...perClass, failClosed: false },
          proxyHeaders: null,
        }),
      ).toThrow();
    });

    it('a proxy budget-exceeded error ends blocked with E_BUDGET_BLOCKED and is never retried', async () => {
      const transport = fakeTransport(() => ({
        kind: 'error',
        code: 'E_BUDGET_BLOCKED',
        retryable: false,
        retryAfterMs: null,
        proxy: NO_PROXY_HEADERS,
      }));
      const { client } = setup({ transport, rates: card({ bound: null, hardCaps: perClass }) });
      expect(await client.call(request())).toMatchObject({
        status: 'blocked',
        code: 'E_BUDGET_BLOCKED',
      });
      expect(transport.sent).toHaveLength(1);
    });
  });

  it('reservations round up to the micro-USD', () => {
    expect(
      boundReservationMicroUsd({
        attempts: 1,
        requestBytes: 1,
        overheadTokens: 0,
        outputCap: 0,
        inputRate: '0.5',
        outputRate: '0',
      }),
    ).toBe(1);
    expect(
      boundReservationMicroUsd({
        attempts: 3,
        requestBytes: 1,
        overheadTokens: 0,
        outputCap: 1,
        inputRate: '0.1',
        outputRate: '0.2',
      }),
    ).toBe(1);
    expect(usdToMicroUsd('1.5e-06')).toBe(2);
    expect(usdToMicroUsd('0.0060001')).toBe(6_001);
  });
});

describe('input guard (E3-D1-02, A§10.3)', () => {
  it('with a verified counter, 100,000 prompt tokens proceed to the budget check and 100,001 do not', async () => {
    const at = fakeTransport(() => ok());
    const atLimit = setup({ transport: at, tokenCounters: [counter(100_000)] });
    expect(await atLimit.client.call(request())).toMatchObject({ status: 'ok' });
    expect(atLimit.ledger.rows).toHaveLength(1);

    const over = fakeTransport(() => ok());
    const overLimit = setup({ transport: over, tokenCounters: [counter(100_001)] });
    expect(await overLimit.client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
    expect(overLimit.ledger.rows).toHaveLength(0);
    expect(over.sent).toHaveLength(0);
  });

  it('framing that crosses the limit, or a repair that crosses it, makes no new reservation or call', async () => {
    // The verified count includes framing: the exact body, not just the message text.
    const framing = fakeTransport(() => ok());
    const content = 'x'.repeat(100_000 - 10);
    const framed = setup({
      transport: framing,
      tokenCounters: [counter((body) => utf8Bytes(body))],
    });
    expect(await framed.client.call(request(content))).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
    expect(framing.sent).toHaveLength(0);

    const repair = fakeTransport(() => ok());
    const repaired = setup({
      transport: repair,
      tokenCounters: [counter((body) => utf8Bytes(body))],
    });
    expect(await repaired.client.call(request('short'))).toMatchObject({ status: 'ok' });
    expect(await repaired.client.call(request(content))).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
    expect(repaired.ledger.rows).toHaveLength(1);
    expect(repair.sent).toHaveLength(1);
  });

  it('an unverified count under a hard spending cap is E_CONTEXT_LIMIT: a cap does not prove prompt length', async () => {
    const transport = fakeTransport(() => ok());
    const hardCaps: RatesCard['hardCaps'] = {
      mode: 'per_class',
      probeUsd: '1.00',
      nonDemoUsd: '7.50',
      demoUsd: '1.50',
      failClosed: true,
      source: 'organisers',
      confirmedAt: '2026-12-20',
    };
    const { client, ledger } = setup({
      transport,
      tokenCounters: [],
      rates: card({ bound: null, hardCaps }),
    });
    expect(await client.call(request())).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
    expect(ledger.rows).toHaveLength(0);
    expect(transport.sent).toHaveLength(0);
  });

  it('without a verified counter, the confirmed billing bound bytes + overheadTokens is the bound', async () => {
    const transport = fakeTransport(() => ok());
    const { client } = setup({ transport, tokenCounters: [] });
    expect(await client.call(request())).toMatchObject({ status: 'ok' });
    const big = setup({ transport: fakeTransport(() => ok()), tokenCounters: [] });
    expect(await big.client.call(request('x'.repeat(98_000)))).toMatchObject({
      status: 'blocked',
      code: 'E_CONTEXT_LIMIT',
    });
  });
});

describe('fixture transport (GD-8)', () => {
  const files: Record<string, unknown> = {
    'extract/flash-sale/1.json': {
      match: { task: 'extract', scenarioId: 'flash-sale', promptVersion: 'extract@v1' },
      status: 'ok',
      response: SPEC,
      usage: { inputTokens: 900, outputTokens: 120 },
    },
    'extract/refused/1.json': {
      match: { task: 'extract', scenarioId: 'refused', promptVersion: 'extract@v1' },
      status: 'refused',
      response: 'I cannot help with that.',
      usage: null,
    },
    'extract/cut/1.json': {
      match: { task: 'extract', scenarioId: 'cut', promptVersion: 'extract@v1' },
      status: 'incomplete',
      response: '{"domain":"fla',
      usage: { inputTokens: 900, outputTokens: 800 },
    },
    'extract/garbled/1.json': {
      match: { task: 'extract', scenarioId: 'garbled', promptVersion: 'extract@v1' },
      status: 'invalid',
      response: 'Here is the JSON you asked for',
      usage: null,
    },
  };
  const read = (path: string) =>
    Promise.resolve(path in files ? JSON.stringify(files[path]) : null);

  function fixtureClient() {
    return setup({
      transport: createFixtureTransport({ read }),
      rates: card({ rate: false, bound: null }),
    });
  }
  const tagged = (scenarioId: string) => ({ ...request(), tags: [`fixture:${scenarioId}`] });

  it('a fixture hit returns the parsed value with origin fixture and cost 0, and reserves nothing', async () => {
    const { client, ledger, spans } = fixtureClient();
    const result = await client.call(tagged('flash-sale'));
    expect(result).toMatchObject({
      status: 'ok',
      value: SPEC,
      origin: 'fixture',
      costMicroUsd: 0,
      usage: { inputTokens: 900, outputTokens: 120 },
    });
    expect(ledger.rows).toHaveLength(0);
    expect(spans.spans[0]?.llm).toMatchObject({ origin: 'fixture', costMicroUsd: 0 });
  });

  it('an unmatched request is E_FIXTURE_MISSING: no tag, fixture:unknown, a missing file or another prompt version', async () => {
    const { client } = fixtureClient();
    const results = await Promise.all([
      client.call(request()),
      client.call(tagged('unknown')),
      client.call(tagged('no-such-scenario')),
      client.call({ ...tagged('flash-sale'), promptVersion: 'extract@v2' }),
    ]);
    expect(results.map((result) => ('code' in result ? result.code : result.status))).toEqual([
      'E_FIXTURE_MISSING',
      'E_FIXTURE_MISSING',
      'E_FIXTURE_MISSING',
      'E_FIXTURE_MISSING',
    ]);
  });

  it('fixture refusal, truncation and invalid output surface as refused, incomplete and invalid', async () => {
    const { client } = fixtureClient();
    const statuses = [];
    for (const scenarioId of ['refused', 'cut', 'garbled']) {
      statuses.push((await client.call(tagged(scenarioId))).status);
    }
    expect(statuses).toEqual(['refused', 'incomplete', 'invalid']);
  });
});
