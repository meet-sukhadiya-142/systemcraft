import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type LlmFixture, ratesCardSchema } from '@systemcraft/domain';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  answer,
  type AttemptRequest,
  boundSourceOf,
  createCaller,
  createMemoryBudget,
  createMemoryRecorder,
  fileFixtures,
  fixtureTransport,
  type FixtureSource,
  type LlmTransport,
  type Plan,
  RATES_CARD,
  type RatesCard,
  ratesConfirmed,
  reservationFor,
  type TransportAnswer,
} from '../src/index.js';

// Module 09 LLM-02 and LLM-03 without a network: the rates card and its bound-source gate, the fixture transport
// (GD-8) and the call chain (cache, retries, fallback, reservations, validation) over the in-memory recorder.

const rate = (input: number, output: number) => ({
  rate: {
    inputUsdPerMTok: input,
    outputUsdPerMTok: output,
    source: 'test',
    confirmedAt: '2026-12-23',
  },
  billingBound: null,
});
const card = (patch: Partial<RatesCard> = {}): RatesCard => ({
  version: 'test',
  estimateOverheadTokens: 2048,
  models: { a: rate(1, 2), b: rate(3, 4), unrated: { rate: null, billingBound: null } },
  hardCaps: null,
  proxyHeaders: null,
  appCap: null,
  ...patch,
});

describe('rates card and the bound-source gate (LLM-FR-14)', () => {
  it('the committed card parses, rates every preset model and records no bound source yet', () => {
    expect(ratesCardSchema.safeParse(RATES_CARD).success).toBe(true);
    for (const model of [
      'Hack-C-haiku-5-5',
      'Hack-C-sonnet-5-5',
      'Hack-C-opus-5-5',
      'gpt-6-luna',
      'gpt-6.2-sol',
      'gpt-6.3-astra',
    ]) {
      expect(RATES_CARD.models[model]?.rate, model).not.toBeNull();
    }
    expect(RATES_CARD).toMatchObject({ hardCaps: null, appCap: null, proxyHeaders: null });
    expect(ratesConfirmed(['Hack-C-haiku-5-5'], 'crest')).toBe(false);
    expect(ratesConfirmed(['gpt-6-luna'], 'local')).toBe(true);
  });

  it('a hard cap without failClosed: true fails to load', () => {
    const caps = { mode: 'single_key', capUsd: 1, source: 'x', confirmedAt: '2026-12-23' };
    expect(
      ratesCardSchema.safeParse({ ...card(), hardCaps: { ...caps, failClosed: true } }).success,
    ).toBe(true);
    expect(
      ratesCardSchema.safeParse({ ...card(), hardCaps: { ...caps, failClosed: false } }).success,
    ).toBe(false);
    expect(ratesCardSchema.safeParse({ ...card(), hardCaps: caps }).success).toBe(false);
  });

  it('without an accepted bound source nothing is sent; local accepts the app cap', () => {
    expect(reservationFor('a', 100, 10, 'crest', card())).toEqual({
      ok: false,
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(reservationFor('unrated', 100, 10, 'local', card())).toEqual({
      ok: false,
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(boundSourceOf('a', 'local', card())).toBe('app_cap');
    const appCap = card({ appCap: { source: 'P-1 accepted', confirmedAt: '2026-12-23' } });
    expect(boundSourceOf('a', 'crest', appCap)).toBe('app_cap');
    // (100 bytes + 2,048) × $1/M + 10 × $2/M, rounded up.
    expect(reservationFor('a', 100, 10, 'crest', appCap)).toEqual({
      ok: true,
      microUsd: Math.ceil((2148 * 1_000_000 + 10 * 2_000_000) / 1_000_000),
      bound: 'app_cap',
      overheadTokens: 2048,
      attempts: 1,
    });
  });

  it('a billing bound reserves maxAttempts at the highest rates of the models that may serve', () => {
    const bound = card({
      models: {
        a: {
          ...rate(1, 2),
          billingBound: {
            overheadTokens: 100,
            maxAttempts: 3,
            servedBy: ['a', 'b'],
            source: 'org',
            confirmedAt: '2026-12-23',
          },
        },
        b: rate(3, 4),
      },
    });
    expect(reservationFor('a', 900, 10, 'crest', bound)).toMatchObject({
      ok: true,
      bound: 'billing_bound',
      microUsd: Math.ceil((3 * (1000 * 3_000_000 + 10 * 4_000_000)) / 1_000_000),
    });
    const servedByUnrated = card({
      models: {
        a: {
          ...rate(1, 2),
          billingBound: {
            overheadTokens: 1,
            maxAttempts: 1,
            servedBy: ['x'],
            source: 'o',
            confirmedAt: '2026-12-23',
          },
        },
      },
    });
    expect(reservationFor('a', 1, 1, 'crest', servedByUnrated)).toEqual({
      ok: false,
      code: 'E_RATES_UNCONFIRMED',
    });
  });

  it('fail-closed hard caps are a bound source', () => {
    const caps = card({
      hardCaps: {
        mode: 'single_key',
        capUsd: 1,
        failClosed: true,
        source: 'org',
        confirmedAt: '2026-12-23',
      },
    });
    expect(boundSourceOf('a', 'crest', caps)).toBe('hard_caps');
  });
});

const output = z.strictObject({ summary: z.string() });
const fixture = (patch: Partial<LlmFixture> = {}): LlmFixture => ({
  description: 'A synthetic review.',
  match: { task: 'review', scenarioId: 's1', promptVersion: 'review@v1' },
  status: 'ok',
  response: { summary: 'Fine.' },
  usage: { inputTokens: 10, outputTokens: 5 },
  ...patch,
});

describe('fixture transport (GD-8, LLM-FR-02)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-fixtures-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (task: string, scenario: string, attempt: number, body: unknown) => {
    mkdirSync(join(dir, task, scenario), { recursive: true });
    writeFileSync(join(dir, task, scenario, `${attempt}.json`), JSON.stringify(body));
  };
  const request = (patch: Partial<AttemptRequest> = {}): AttemptRequest => ({
    task: 'review',
    effort: 'medium',
    messages: [{ role: 'user', content: 'Review.' }],
    promptVersion: 'review@v1',
    route: 'primary',
    callNo: 1,
    scenarioId: 's1',
    ...patch,
  });
  const send = (source: FixtureSource, patch?: Partial<AttemptRequest>) => {
    const t = fixtureTransport(source);
    const plan = t.plan(request(patch)) as Extract<Plan, { ok: true }>;
    return t.send(request(patch), plan);
  };

  it('answers from ai/fixtures/<task>/<scenario>/<attempt>.json at no cost, with each status distinct', async () => {
    write('review', 's1', 1, fixture());
    for (const [i, status] of (['refused', 'incomplete', 'invalid', 'error'] as const).entries()) {
      write('review', 's1', i + 2, fixture({ status, response: null }));
    }
    const source = fileFixtures(dir);
    expect(await send(source)).toMatchObject({
      status: 'ok',
      value: { summary: 'Fine.' },
      costMicroUsd: 0,
    });
    expect(await send(source, { callNo: 2 })).toMatchObject({
      status: 'refused',
      code: 'E_REFUSED',
    });
    expect(await send(source, { callNo: 3 })).toMatchObject({
      status: 'incomplete',
      code: 'E_INCOMPLETE_RESPONSE',
    });
    expect(await send(source, { callNo: 4 })).toMatchObject({
      status: 'invalid',
      code: 'E_SCHEMA_INVALID',
    });
    expect(await send(source, { callNo: 5 })).toMatchObject({
      status: 'error',
      code: 'E_GATEWAY_UNAVAILABLE',
    });
  });

  it('E_FIXTURE_MISSING when nothing matches: no scenario, no file, another prompt version or a misfiled record', async () => {
    write(
      'review',
      's2',
      1,
      fixture({ match: { task: 'review', scenarioId: 'other', promptVersion: 'review@v1' } }),
    );
    const source = fileFixtures(dir);
    const missing = { status: 'error', code: 'E_FIXTURE_MISSING', costMicroUsd: 0 };
    expect(await send(source, { scenarioId: null })).toMatchObject(missing);
    expect(await send(source, { callNo: 9 })).toMatchObject(missing);
    expect(await send(source, { promptVersion: 'review@v2' })).toMatchObject(missing);
    expect(await send(source, { scenarioId: 's2' })).toMatchObject(missing);
    expect(await send(source, { scenarioId: '../../etc' })).toMatchObject(missing);
  });
});

/** A transport double: scripted answers, a fixed reservation, an optional fallback model. */
function scripted(
  answers: TransportAnswer[],
  options: { reservation?: number; fallback?: string | null; refuse?: Plan } = {},
) {
  const sent: AttemptRequest[] = [];
  const transport: LlmTransport = {
    origin: 'live',
    plan(request) {
      if (options.refuse && !options.refuse.ok) return options.refuse;
      const model = request.route === 'fallback' ? (options.fallback ?? null) : 'primary-model';
      if (model === null) return { ok: false, code: 'E_ROUTE_UNAVAILABLE', model: null };
      return {
        ok: true,
        model,
        effort: request.effort,
        maxOutputTokens: 100,
        reasoningEffort: null,
        reservationMicroUsd: options.reservation ?? 100,
        bound: 'app_cap',
        output: 'json_object',
      };
    },
    async send(request) {
      sent.push(request);
      return answers.shift() ?? answer('error', 'E_GATEWAY_UNAVAILABLE');
    },
  };
  return { transport, sent };
}

const ok = (value: unknown, cost = 40) =>
  answer('ok', null, {
    value,
    costMicroUsd: cost,
    costSource: 'usage_rates',
    usage: { inputTokens: 3, outputTokens: 2 },
  });
const transient = (retryAfterMs: number | null = null) =>
  answer('error', 'E_GATEWAY_UNAVAILABLE', { retryable: true, retryAfterMs });
const call = {
  task: 'review' as const,
  schema: output,
  projectId: 'prj_aaaaaaaaaaaaaaaa',
  contextHash: 'c',
  promptVersion: 'review@v1',
  messages: [{ role: 'user' as const, content: 'Review this.' }],
};

function setup(
  answers: TransportAnswer[],
  options: Parameters<typeof scripted>[1] & {
    cap?: number;
    allowance?: number;
    deadline?: number;
  } = {},
) {
  const budget = createMemoryBudget(options.cap ?? 1);
  const recorder = createMemoryRecorder(
    budget,
    options.allowance === undefined ? {} : { allowance: options.allowance },
  );
  const { transport, sent } = scripted(answers, options);
  const waits: number[] = [];
  const caller = createCaller({
    transport,
    recorder,
    scenarioId: null,
    sleep: async (ms) => {
      waits.push(ms);
    },
    now: () => 1_000_000,
    ...(options.deadline === undefined ? {} : { deadline: () => options.deadline! }),
  });
  return { caller, recorder, budget, sent, waits };
}

describe('LLMClient.call<T>: the call chain (LLM-FR-01, LLM-FR-11, LLM-FR-15)', () => {
  it('validates an answer, caches only validated content and answers the same call from the cache at no charge', async () => {
    const { caller, recorder, budget } = setup([ok({ summary: 'Fine.' })]);
    expect(await caller.call(call)).toMatchObject({
      status: 'ok',
      value: { summary: 'Fine.' },
      cached: false,
      costMicroUsd: 40,
    });
    expect(budget.summary()).toMatchObject({ committedMicroUsd: 40, openReservations: 0 });
    expect(await caller.call(call)).toMatchObject({
      status: 'ok',
      cached: true,
      costMicroUsd: 0,
      attempt: 2,
    });
    expect(budget.summary().committedMicroUsd).toBe(40);
    expect(recorder.events.map((e) => [e.status, e.cached])).toEqual([
      ['ok', false],
      ['ok', true],
    ]);
    expect(recorder.spans[0]).toMatchObject({ status: 'ok', reservationId: expect.any(String) });
  });

  it('a schema failure is invalid, never cached and never retried or rerouted', async () => {
    const { caller, recorder, sent } = setup([ok({ wrong: true }), ok({ summary: 'later' })], {
      fallback: 'fb',
    });
    expect(await caller.call(call)).toMatchObject({ status: 'invalid', code: 'E_SCHEMA_INVALID' });
    expect(sent).toHaveLength(1);
    expect(recorder.cache.size).toBe(0);
  });

  it('retries a 429 after its Retry-After with a new reservation for each attempt', async () => {
    const { caller, recorder, sent, waits, budget } = setup([
      transient(250),
      ok({ summary: 'Fine.' }),
    ]);
    expect(await caller.call(call)).toMatchObject({ status: 'ok', attempt: 1 });
    expect(sent.map((r) => r.route)).toEqual(['primary', 'primary']);
    expect(waits).toEqual([250]);
    // The failed attempt may have been billed, so it keeps its reservation (unknown); the second settles at 40.
    expect(budget.summary().committedMicroUsd).toBe(100 + 40);
    expect(recorder.events.map((e) => [e.retry, e.status])).toEqual([
      [0, 'error'],
      [1, 'ok'],
    ]);
    expect(new Set(recorder.spans.map((s) => s.reservationId)).size).toBe(2);
  });

  it('makes at most two retries, the second on the fallback route', async () => {
    const { caller, sent } = setup(
      [transient(), transient(), transient(), ok({ summary: 'never' })],
      { fallback: 'fb-model' },
    );
    expect(await caller.call(call)).toMatchObject({
      status: 'error',
      code: 'E_GATEWAY_UNAVAILABLE',
    });
    expect(sent.map((r) => r.route)).toEqual(['primary', 'primary', 'fallback']);
  });

  it('a non-retryable failure and a budget refusal from the provider are not retried', async () => {
    const http400 = setup([answer('error', 'E_GATEWAY_UNAVAILABLE'), ok({ summary: 'x' })]);
    expect(await http400.caller.call(call)).toMatchObject({ status: 'error' });
    expect(http400.sent).toHaveLength(1);
    const refused = setup([
      answer('blocked', 'E_BUDGET_BLOCKED', { costMicroUsd: 0 }),
      ok({ summary: 'x' }),
    ]);
    expect(await refused.caller.call(call)).toMatchObject({
      status: 'blocked',
      code: 'E_BUDGET_BLOCKED',
    });
    expect(refused.sent).toHaveLength(1);
    expect(refused.budget.summary().committedMicroUsd).toBe(0);
  });

  it('a retry that no longer fits the cap is blocked and never sent; the failed attempt keeps its reservation', async () => {
    // Cap 150 µUSD: the first reservation of 100 fits, a second of 100 does not.
    const { caller, sent, budget } = setup([transient(), ok({ summary: 'x' })], { cap: 0.000_15 });
    expect(await caller.call(call)).toMatchObject({ status: 'blocked', code: 'E_BUDGET_BLOCKED' });
    expect(sent).toHaveLength(1);
    expect(budget.summary()).toMatchObject({ committedMicroUsd: 100, openReservations: 0 });
  });

  it('no retry starts past the attempt deadline or for a Retry-After beyond the limit', async () => {
    const late = setup([transient(5_000), ok({ summary: 'x' })], { deadline: 1_002_000 });
    expect(await late.caller.call(call)).toMatchObject({ status: 'error' });
    expect(late.sent).toHaveLength(1);
    const long = setup([transient(120_000), ok({ summary: 'x' })]);
    expect(await long.caller.call(call)).toMatchObject({ status: 'error' });
    expect(long.sent).toHaveLength(1);
  });

  describe('an answer that is cut off', () => {
    const cut = () =>
      answer('incomplete', 'E_INCOMPLETE_RESPONSE', {
        costMicroUsd: 60,
        costSource: 'usage_rates',
        latencyMs: 8_000,
      });

    it('is asked for once more with more room, as an attempt of its own that costs no second call', async () => {
      const { caller, recorder, sent, waits, budget } = setup([cut(), ok({ summary: 'Fine.' })], {
        allowance: 1,
      });
      expect(await caller.call(call)).toMatchObject({ status: 'ok', value: { summary: 'Fine.' } });
      expect(sent.map((r) => [r.route, r.moreRoom ?? false])).toEqual([
        ['primary', false],
        ['primary', true],
      ]);
      expect(waits).toEqual([]);
      // Both were billed, and the one that was cut off is never cached.
      expect(budget.summary().committedMicroUsd).toBe(60 + 40);
      expect(recorder.events.map((e) => [e.retry, e.status])).toEqual([
        [0, 'incomplete'],
        [1, 'ok'],
      ]);
      expect(recorder.cache.size).toBe(1);
    });

    it('a second time is the end of it, whatever retries are left', async () => {
      const { caller, sent } = setup([cut(), cut(), ok({ summary: 'never' })], { fallback: 'fb' });
      expect(await caller.call(call)).toMatchObject({
        status: 'incomplete',
        code: 'E_INCOMPLETE_RESPONSE',
      });
      expect(sent).toHaveLength(2);
    });

    it('keeps its room when the gateway then fails for a moment', async () => {
      const { caller, sent } = setup([cut(), transient(), ok({ summary: 'Fine.' })]);
      expect(await caller.call(call)).toMatchObject({ status: 'ok' });
      expect(sent.map((r) => r.moreRoom ?? false)).toEqual([false, true, true]);
    });

    it('is not asked for again when a longer answer would not be there in time', async () => {
      const late = setup([cut(), ok({ summary: 'x' })], { deadline: 1_000_000 + 15_000 });
      expect(await late.caller.call(call)).toMatchObject({ status: 'incomplete' });
      expect(late.sent).toHaveLength(1);
      const intime = setup([cut(), ok({ summary: 'x' })], { deadline: 1_000_000 + 17_000 });
      expect(await intime.caller.call(call)).toMatchObject({ status: 'ok' });
    });
  });

  it('a plan refusal or an exhausted allowance is blocked before any reservation or call', async () => {
    const unrouted = setup([ok({ summary: 'x' })], {
      refuse: { ok: false, code: 'E_RATES_UNCONFIRMED', model: 'm' },
    });
    expect(await unrouted.caller.call(call)).toMatchObject({
      status: 'blocked',
      code: 'E_RATES_UNCONFIRMED',
    });
    expect(unrouted.sent).toHaveLength(0);
    expect(unrouted.recorder.events).toEqual([expect.objectContaining({ status: 'blocked' })]);
    const spent = setup([ok({ summary: 'x' })], { allowance: 0 });
    expect(await spent.caller.call(call)).toMatchObject({
      status: 'blocked',
      code: 'E_ALLOWANCE_EXHAUSTED',
    });
    expect(spent.budget.summary().openReservations).toBe(0);
  });

  it('runs end to end on fixtures: each call of a task reads the next attempt file', async () => {
    const records: Record<string, LlmFixture> = {
      '1': fixture(),
      '2': fixture({ status: 'refused', response: null, usage: null }),
    };
    const source: FixtureSource = {
      index: async () => ({}),
      read: async (_task, _scenario, attempt) => records[String(attempt)],
    };
    const budget = createMemoryBudget(1);
    const caller = createCaller({
      transport: fixtureTransport(source),
      recorder: createMemoryRecorder(budget),
      scenarioId: 's1',
    });
    expect(await caller.call(call)).toMatchObject({
      status: 'ok',
      origin: 'fixture',
      costMicroUsd: 0,
    });
    expect(await caller.call({ ...call, contextHash: 'other' })).toMatchObject({
      status: 'refused',
      code: 'E_REFUSED',
      attempt: 2,
    });
    expect(budget.summary().committedMicroUsd).toBe(0);
  });
});
