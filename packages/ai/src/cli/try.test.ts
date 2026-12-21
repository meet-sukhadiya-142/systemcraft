import { describe, expect, it } from 'vitest';
import type { ChatClient, ClientOptions } from '@systemcraft/llm';
import { parseTryArgs, runTry } from './try.js';

// `pnpm llm:try`: the same extraction path on fixtures, on OpenAI (an injected fake SDK client, so no network) and
// refused on the gateway outside the shared ledger.
const FLASH_SALE =
  'Flash-sale checkout for limited sneaker drops: normal traffic is 2,000 RPS with 10× peaks lasting 15 minutes, about 8 times a month. Keep the bill within $3,000/month. Shoppers pay through a third-party payment provider and get an order confirmation email.';
const SPEC = {
  domain: 'flash_sale',
  summary: 'A flash-sale checkout with payments and confirmation emails.',
  capabilities: [{ id: 'idempotent_payments', level: 'must' }],
  stated: [{ name: 'rps', inputId: 'in-1' }],
  unmapped: [],
  assumptions: [],
};

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { out: (text: string) => out.push(text), err: (text: string) => err.push(text) },
  };
}

describe('pnpm llm:try', () => {
  it('answers from the fixture library on LLM_TRANSPORT=fixture, with no model call', async () => {
    const { out, io } = capture();
    const code = await runTry([FLASH_SALE], { APP_ENV: 'local', LLM_TRANSPORT: 'fixture' }, io);
    expect(code).toBe(0);
    expect(out.join('')).toContain('fixture (fixture:flash-sale)');
    expect(out.join('')).toContain('status ok · origin fixture');
    expect(out.join('')).toContain('"name": "rps"');
  });

  it('calls OpenAI with your own key when LLM_PROVIDER=openai, and prices the call from its usage', async () => {
    const created: ClientOptions[] = [];
    const client: ChatClient = {
      complete: () =>
        Promise.resolve({
          data: {
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(SPEC) } }],
            usage: { prompt_tokens: 1_000, completion_tokens: 200 },
          },
          headers: { get: () => null },
        }),
    };
    const { out, io } = capture();
    const code = await runTry(
      [FLASH_SALE],
      {
        APP_ENV: 'local',
        LLM_TRANSPORT: 'direct',
        LLM_PROVIDER: 'openai',
        OPENAI_API_KEY: 'sk-test',
        OPENAI_MODEL_ROUTES: JSON.stringify({
          extract: { primary: 'gpt-4.1-mini', fallback: null },
        }),
      },
      {
        ...io,
        createClient: (options) => {
          created.push(options);
          return client;
        },
      },
    );
    expect(code).toBe(0);
    expect(created.map((options) => options.baseURL)).toEqual(['https://api.openai.com/v1']);
    expect(out.join('')).toContain('openai · model gpt-4.1-mini');
    expect(out.join('')).toContain('cost $0.000720 (usage_rates)');
  });

  it('refuses the Crest gateway outside the shared ledger, without building a client', async () => {
    const { err, io } = capture();
    let built = false;
    const code = await runTry(
      [FLASH_SALE],
      {
        APP_ENV: 'spike',
        LLM_TRANSPORT: 'direct',
        LLM_BASE_URL: 'https://gateway.example.test',
        LLM_API_KEY: 'team-key',
        MODEL_ROUTES: JSON.stringify({ extract: { primary: 'm-fast', fallback: null } }),
        LLM_BUDGET_USD: '10',
      },
      {
        ...io,
        createClient: () => {
          built = true;
          throw new Error('no client may be built');
        },
      },
    );
    expect(code).toBe(2);
    expect(built).toBe(false);
    expect(err.join('')).toContain('shared ledger');
  });

  it('reports configuration and usage errors before anything runs', async () => {
    const { err, io } = capture();
    expect(await runTry([FLASH_SALE], { APP_ENV: 'local', LLM_TRANSPORT: 'direct' }, io)).toBe(2);
    expect(err.join('')).toContain('LLM_PROVIDER=openai');
    expect(parseTryArgs([])).toMatchObject({ kind: 'error' });
    expect(parseTryArgs(['--fixture'])).toMatchObject({
      kind: 'error',
      message: '--fixture needs a value',
    });
    expect(parseTryArgs(['a', 'b', '--fixture', 'i1'])).toEqual({
      kind: 'run',
      text: 'a b',
      fixture: 'i1',
      capabilities: expect.any(Array),
    });
  });
});
