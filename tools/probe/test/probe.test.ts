import { PRESETS, type ProviderConfig, RATES_CARD } from '@systemcraft/llm';
import { describe, expect, it } from 'vitest';
import { dryRunAttribution, dryRunRates, dryRunTransport } from '../src/dry-run.js';
import { PROMPTS } from '../src/prompts.js';
import { PROBE_CAP_USD, ProbeRefused, runProbe } from '../src/probe.js';

// Module 09 LLM-04: the probe's dry run against the fixture double, its spike-only guard and its early stops.

const provider = (preset: 'crest' | 'openai' = 'crest'): ProviderConfig => ({
  preset,
  baseUrl: 'https://dry-run.invalid',
  apiKey: 'sk-sentinel-probe',
  tokenParam: PRESETS[preset].tokenParam,
  efforts: PRESETS[preset].efforts,
  caFiles: [],
  checkTimeoutMs: 1000,
  requestTimeoutMs: 1000,
});

const dry = (patch: Partial<Parameters<typeof runProbe>[0]> = {}) =>
  runProbe({
    appEnv: 'spike',
    preset: 'crest',
    provider: provider(),
    mode: 'dry_run',
    transport: dryRunTransport('crest'),
    rates: dryRunRates(),
    attribution: dryRunAttribution,
    ...patch,
  });

describe('tools/probe (LLM-04)', () => {
  it('has five synthetic prompts per profile, four critic designs with a planted issue and one clean', () => {
    for (const profile of ['fast', 'design', 'explain', 'critic']) {
      expect(PROMPTS.filter((p) => p.profile === profile)).toHaveLength(5);
    }
    const critic = PROMPTS.filter((p) => p.profile === 'critic');
    expect(critic.filter((p) => p.planted).length).toBe(4);
    expect(critic.filter((p) => p.planted === null).length).toBe(1);
  });

  it('refuses to start outside APP_ENV=spike', async () => {
    for (const appEnv of ['local', 'preview', 'crest']) {
      await expect(dry({ appEnv })).rejects.toBeInstanceOf(ProbeRefused);
    }
  });

  it('completes the dry run within the cap and reports no prompt, answer or key', async () => {
    const transport = dryRunTransport('crest');
    const report = await dry({ transport });
    expect(report).toMatchObject({ mode: 'dry_run', stoppedAt: null, status: 'complete' });
    const defaults = report.candidates.filter((c) => c.role === 'default');
    expect(defaults.map((c) => [c.profile, c.verdict])).toEqual([
      ['fast', 'qualified (deterministic bars)'],
      ['design', 'qualified (deterministic bars)'],
      ['explain', 'qualified (deterministic bars)'],
      ['critic', 'qualified (deterministic bars)'],
    ]);
    expect(defaults.find((c) => c.profile === 'critic')?.planted).toEqual({ found: 4, of: 4 });
    expect(report.spend.committedMicroUsd).toBeLessThanOrEqual(PROBE_CAP_USD * 1_000_000);
    const text = JSON.stringify(report);
    expect(text).not.toContain('sk-sentinel');
    expect(text).not.toContain(PROMPTS[0]!.messages[1]!.content.slice(0, 40));
  });

  it('stops after the single header-check call when the attempt-count and deployment headers are missing', async () => {
    const transport = dryRunTransport('crest', { headers: false });
    const report = await dry({ transport });
    expect(report.stoppedAt).toBe('headers');
    expect(transport.calls).toBe(1);
    expect(report.spend.calls).toBe(1);
    expect(new Set(report.candidates.map((c) => c.verdict))).toEqual(
      new Set(['not qualified (headers)']),
    );
  });

  it('sends nothing without an attribution source or without an accepted bound source', async () => {
    const noAttribution = dryRunTransport('crest');
    const blocked = await dry({ transport: noAttribution, attribution: async () => null });
    expect(blocked).toMatchObject({
      stoppedAt: 'attribution',
      status: 'blocked: attribution unavailable',
    });
    expect(noAttribution.calls).toBe(0);

    const noBound = dryRunTransport('crest');
    const held = await dry({ transport: noBound, rates: RATES_CARD });
    expect(held).toMatchObject({ stoppedAt: 'rates', status: 'blocked: rates unconfirmed' });
    expect(noBound.calls).toBe(0);
  });
});
