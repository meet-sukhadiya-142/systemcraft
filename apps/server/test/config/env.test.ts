import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config/env.js';

const SESSION_SECRET = randomBytes(32).toString('base64');
const HOSTED_CODE = 'a'.repeat(20);

function local(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    APP_ENV: 'local',
    DATABASE_URL: 'postgres://systemcraft:secret@localhost:5432/systemcraft',
    APP_ACCESS_CODE: 'eight-ch',
    SESSION_SECRET,
    LLM_TRANSPORT: 'fixture',
    ...overrides,
  };
}

function violationsOf(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.violations;
    }
    throw error;
  }
  return [];
}

describe('loadConfig', () => {
  it('accepts a minimal local environment with simulated AI and API docs', () => {
    const config = loadConfig(local());
    expect(config).toMatchObject({
      appEnv: 'local',
      role: 'all',
      port: 3000,
      llmTransport: 'fixture',
      aiMode: 'simulated',
      judgeAccessCode: null,
      trustProxy: false,
      secureTransport: false,
      apiDocs: true,
    });
    expect(config.sessionKey).toHaveLength(32);
  });

  it('refuses APP_ENV=spike and unknown environments', () => {
    expect(violationsOf(local({ APP_ENV: 'spike' }))[0]).toMatch(/tools\/probe/);
    expect(violationsOf(local({ APP_ENV: 'staging' }))).toEqual([
      'APP_ENV must be one of local, preview, crest',
    ]);
  });

  it('names every violated rule without printing values', () => {
    const secret = 'leaky-secret-value';
    const violations = violationsOf(
      local({
        DATABASE_URL: '',
        SESSION_SECRET: secret,
        LLM_TRANSPORT: 'direct',
        LLM_API_KEY: secret,
      }),
    );
    expect(violations).toEqual([
      'DATABASE_URL is required',
      'SESSION_SECRET must be base64 that decodes to exactly 32 bytes',
      'LLM_TRANSPORT must be fixture when APP_ENV=local',
      'LLM_API_KEY must be absent when APP_ENV=local',
    ]);
    expect(violations.join('\n')).not.toContain(secret);
  });

  it('requires 20-character access codes on preview and turns on proxy trust and secure cookies', () => {
    expect(violationsOf(local({ APP_ENV: 'preview' }))).toEqual([
      'APP_ACCESS_CODE must be 20–128 characters on this APP_ENV',
    ]);
    const config = loadConfig(local({ APP_ENV: 'preview', APP_ACCESS_CODE: HOSTED_CODE }));
    expect(config).toMatchObject({ trustProxy: true, secureTransport: true, apiDocs: true });
  });

  it('requires the gateway, a judge code and a capped budget on crest, and hides API docs', () => {
    const violations = violationsOf(local({ APP_ENV: 'crest', APP_ACCESS_CODE: HOSTED_CODE }));
    expect(violations).toEqual([
      'LLM_TRANSPORT must be direct when APP_ENV=crest',
      'LLM_BASE_URL is required when APP_ENV=crest',
      'LLM_API_KEY is required when APP_ENV=crest',
      'MODEL_ROUTES is required when APP_ENV=crest',
      'NODE_EXTRA_CA_CERTS is required when APP_ENV=crest',
      'LLM_BUDGET_USD is required when APP_ENV=crest and must be exactly 10',
      'JUDGE_ACCESS_CODE must be 20–128 characters on this APP_ENV',
    ]);
  });

  it('accepts only the whole $10 budget wherever LLM_BUDGET_USD is set', () => {
    const crest = local({ APP_ENV: 'crest', APP_ACCESS_CODE: HOSTED_CODE, LLM_BUDGET_USD: '7.5' });
    expect(violationsOf(crest)).toContain('LLM_BUDGET_USD must be exactly 10');
    expect(violationsOf(local({ LLM_BUDGET_USD: '5' }))).toEqual([
      'LLM_BUDGET_USD must be exactly 10',
    ]);
    expect(violationsOf(local({ LLM_BUDGET_USD: '10' }))).toEqual([]);
  });

  it('rejects a gateway URL with a path', () => {
    const violations = violationsOf(
      local({
        APP_ENV: 'crest',
        APP_ACCESS_CODE: HOSTED_CODE,
        LLM_BASE_URL: 'https://gateway.example/v1',
      }),
    );
    expect(violations).toContain(
      'LLM_BASE_URL must be an HTTPS origin with no path, trailing slash or /v1',
    );
  });

  it('rejects a judge code outside crest', () => {
    expect(violationsOf(local({ JUDGE_ACCESS_CODE: HOSTED_CODE }))).toEqual([
      'JUDGE_ACCESS_CODE must be absent when APP_ENV=local',
    ]);
  });
});
