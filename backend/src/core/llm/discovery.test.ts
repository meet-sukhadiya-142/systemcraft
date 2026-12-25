import type { CheckResult, ProviderConfig } from '@systemcraft/llm';
import { describe, expect, it, vi } from 'vitest';
import { providerConfig } from '../config/env.js';
import { testApp, testEnv } from '../testing.js';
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
});
