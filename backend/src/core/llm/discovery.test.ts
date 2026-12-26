import type { CheckResult, ProviderConfig } from '@systemcraft/llm';
import { describe, expect, it, vi } from 'vitest';
import { providerConfig } from '../config/env.js';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import { dbTestApp, signUp, testApp, testEnv } from '../testing.js';
import { createDiscovery } from './discovery.js';

const env = testEnv({
  LLM_TRANSPORT: 'direct',
  LLM_BASE_URL: 'https://gateway.example.com',
  LLM_API_KEY: 'sk-secret',
});
const provider = providerConfig(env.llm) as ProviderConfig;
const log = { info: vi.fn(), warn: vi.fn() };
const listed = (models: string[]): CheckResult => ({
  ok: true,
  models,
  latencyMs: 1,
  routes: provider.efforts,
  verified: models.includes('Hack-C-opus-5-5'),
  missing: models.includes('Hack-C-opus-5-5') ? [] : ['Hack-C-opus-5-5'],
  available: models.includes('Hack-C-opus-5-5')
    ? (['low', 'medium', 'high', 'advanced'] as const).slice()
    : [],
});

describe('model discovery', () => {
  it('reports unverified while the check fails, retries, then verifies in /api/meta', async () => {
    const results: CheckResult[] = [
      { ok: false, latencyMs: 1, reason: 'tls', status: null, code: 'SELF_SIGNED_CERT_IN_CHAIN' },
      listed(['Hack-C-haiku-5-5']),
      listed(['Hack-C-haiku-5-5', 'Hack-C-opus-5-5']),
    ];
    const check = vi.fn(async () => results.shift()!);
    const discovery = createDiscovery(provider, { retryMs: 5, log: () => log, check });
    const { app } = await testApp({ env, ai: discovery });
    const verified = async () => (await app.inject('/api/meta')).json().routesVerified;

    expect(await verified()).toBe(false);
    await discovery.start();
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(3));
    await vi.waitFor(async () => expect(await verified()).toBe(true));
    expect(log.warn.mock.calls.map((c) => c[1])).toEqual([
      'llm discovery failed; AI profiles blocked',
      'llm routed models missing; using fallbacks or blocking',
    ]);
    expect(JSON.stringify(log.warn.mock.calls)).not.toMatch(/gateway\.example|sk-secret/);
    discovery.stop();
    await app.close();
  });

  it('stops retrying on shutdown', async () => {
    const check = vi.fn(async (): Promise<CheckResult> => listed([]));
    const discovery = createDiscovery(provider, { retryMs: 5, log: () => log, check });
    await discovery.start();
    discovery.stop();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('B-AI-CHECK: a manual check reports counts and a fixed hint, never the endpoint or the key', async () => {
    const results: CheckResult[] = [
      { ok: false, latencyMs: 7, reason: 'tls', status: null, code: 'SELF_SIGNED_CERT_IN_CHAIN' },
      listed(['Hack-C-haiku-5-5', 'Hack-C-opus-5-5']),
    ];
    const check = vi.fn(async () => results.shift()!);
    const discovery = createDiscovery(provider, { retryMs: 60_000, log: () => log, check });
    const failed = await discovery.check();
    expect(failed).toMatchObject({ mode: 'live', ok: false, reason: 'tls', efforts: [] });
    expect(failed.message).toMatch(/certificate/);
    // A second press inside the cool-down shares the first answer instead of calling the endpoint again.
    expect(await discovery.check()).toBe(failed);
    expect(check).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(failed)).not.toMatch(/gateway\.example|sk-secret/);
    discovery.stop();
  });

  it('B-AI-CHECK: POST /api/ai/check needs a session, and simulated mode calls no model', async () => {
    const { app } = await testApp();
    const response = await app.inject({ method: 'POST', url: '/api/ai/check' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it.skipIf(!testDatabaseUrl())(
    'B-AI-CHECK: a signed-in user gets the simulated answer, with no model call',
    async () => {
      const t = await dbTestApp();
      try {
        const { cookie } = await signUp(t.app);
        const response = await t.app.inject({
          method: 'POST',
          url: '/api/ai/check',
          headers: { cookie },
        });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
          mode: 'simulated',
          ok: true,
          latencyMs: null,
          modelsListed: null,
        });
      } finally {
        await t.close();
      }
    },
  );
});
