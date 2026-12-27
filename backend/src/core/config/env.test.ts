import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { ConfigError, GATEWAY_CA_MOUNT, providerConfig, readEnv, readLlmEnv } from './env.js';

const base = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  APP_ACCESS_CODE: 'local-code',
  SESSION_SECRET: Buffer.alloc(32, 1).toString('base64'),
};
const longCode = 'x'.repeat(24);
const dir = mkdtempSync(join(tmpdir(), 'sc-env-'));
const ca = join(dir, 'ca.pem');
writeFileSync(ca, rootCertificates[0]!);
const notPem = join(dir, 'not.pem');
writeFileSync(notPem, 'not a real certificate');
const direct = {
  LLM_TRANSPORT: 'direct',
  LLM_BASE_URL: 'https://api.example.com',
  LLM_API_KEY: 'sk-test',
};

const problems = (env: NodeJS.ProcessEnv) => {
  try {
    readEnv(env);
    return [];
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return error.problems.map((p) => `${p.rule}:${p.variable}`);
  }
};

describe('readEnv', () => {
  it('accepts a minimal local configuration with defaults', () => {
    const env = readEnv(base);
    expect(env).toMatchObject({ appEnv: 'local', role: 'all', port: 3000, host: 'localhost' });
    expect(readEnv({ ...base, HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
    expect(env.llm.transport).toBe('fixture');
    expect(env.logLevel).toBe('debug');
    expect(env.computeThreads).toBeGreaterThanOrEqual(2);
    expect(env.trustProxy).toBe(false);
  });

  it('treats empty values as unset', () => {
    expect(readEnv({ ...base, PORT: '', LLM_BASE_URL: '' }).port).toBe(3000);
  });

  it('reports every problem with the rule and variable, never the value', () => {
    const secret = 'short';
    try {
      readEnv({ ...base, APP_ACCESS_CODE: secret, SESSION_SECRET: 'abc', PORT: '70000' });
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).problems.map((p) => p.variable).sort()).toEqual([
        'APP_ACCESS_CODE',
        'PORT',
        'SESSION_SECRET',
      ]);
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it.each([
    ['spike', { APP_ENV: 'spike' }, 'spike-refused:APP_ENV'],
    ['a retired variable', { OPENAI_API_KEY: 'sk' }, 'retired-variable:OPENAI_API_KEY'],
    ['ROLE other than all', { ROLE: 'worker' }, 'role-core:ROLE'],
    [
      'a judge code outside crest',
      { JUDGE_ACCESS_CODE: longCode },
      'judge-code-crest-only:JUDGE_ACCESS_CODE',
    ],
    ['provider variables with fixture', { LLM_API_KEY: 'sk' }, 'fixture-no-provider:LLM_API_KEY'],
    ['direct without a key', { ...direct, LLM_API_KEY: '' }, 'direct-requires:LLM_API_KEY'],
    [
      'the demo key locally',
      { ...direct, LLM_API_KEY_DEMO: 'sk2' },
      'demo-key-crest-only:LLM_API_KEY_DEMO',
    ],
    [
      'a base URL with /v1',
      { ...direct, LLM_BASE_URL: 'https://api.example.com/v1' },
      'invalid-value:LLM_BASE_URL',
    ],
    [
      'the gateway CA locally',
      { ...direct, LLM_CA_BUNDLE: GATEWAY_CA_MOUNT },
      'no-crest-key-locally:LLM_CA_BUNDLE',
    ],
    [
      'an unreadable CA file',
      { ...direct, LLM_CA_BUNDLE: '/nope/ca.pem' },
      'ca-bundle-readable:LLM_CA_BUNDLE',
    ],
    ['a budget other than 10', { LLM_BUDGET_USD: '20' }, 'invalid-value:LLM_BUDGET_USD'],
    [
      'a CA file that is not PEM',
      { ...direct, LLM_CA_BUNDLE: notPem },
      'ca-bundle-readable:LLM_CA_BUNDLE',
    ],
    [
      'disabled TLS verification',
      { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
      'tls-verification-on:NODE_TLS_REJECT_UNAUTHORIZED',
    ],
    [
      'routes of the wrong shape',
      { ...direct, LLM_MODEL_ROUTES: '{"fast":"m"}' },
      'invalid-value:LLM_MODEL_ROUTES',
    ],
    [
      'the crest preset without its origin',
      { ...direct, LLM_BASE_URL: '' },
      'direct-requires:LLM_BASE_URL',
    ],
    ['an unknown preset', { LLM_PRESET: 'azure' }, 'invalid-value:LLM_PRESET'],
  ])('refuses %s', (_name, overrides, expected) => {
    expect(problems({ ...base, ...overrides })).toContain(expected);
  });

  it('allows direct locally with a developer key and a corporate CA', () => {
    const env = readEnv({
      ...base,
      ...direct,
      LLM_CA_BUNDLE: ca,
      LLM_TOKEN_PARAM: 'max_completion_tokens',
    });
    expect(env.llm).toMatchObject({
      transport: 'direct',
      caBundle: [ca],
      tokenParam: 'max_completion_tokens',
    });
  });

  it('defaults to the crest preset and switches to OpenAI with the preset and a key', () => {
    expect(readEnv(base).llm).toMatchObject({ preset: 'crest', tokenParam: 'max_tokens' });
    expect(readEnv({ ...base, ...direct }).llm.efforts.medium.fast.primary).toBe(
      'Hack-C-haiku-5-5',
    );

    const openai = readEnv({
      ...base,
      LLM_TRANSPORT: 'direct',
      LLM_PRESET: 'openai',
      LLM_API_KEY: 'sk',
    });
    expect(providerConfig(openai.llm)).toMatchObject({
      baseUrl: 'https://api.openai.com',
      tokenParam: 'max_completion_tokens',
      efforts: {
        medium: { fast: { primary: 'gpt-6-luna' }, critic: { reasoningEffort: 'medium' } },
      },
    });
    const overridden = readEnv({
      ...base,
      ...direct,
      LLM_PRESET: 'openai',
      LLM_TOKEN_PARAM: 'max_tokens',
      LLM_MODEL_ROUTES: '{"fast":{"primary":"gpt-4.1-mini","fallback":null}}',
    }).llm;
    expect(overridden).toMatchObject({
      baseUrl: 'https://api.example.com',
      tokenParam: 'max_tokens',
    });
    expect([
      overridden.efforts.medium.fast.primary,
      overridden.efforts.medium.design.primary,
    ]).toEqual(['gpt-4.1-mini', 'gpt-6.2-sol']);
    expect(providerConfig(readEnv(base).llm)).toBeNull();
  });

  it('reads a relative CA path from the workspace root, wherever pnpm runs', () => {
    const cwd = process.cwd();
    const root = mkdtempSync(join(tmpdir(), 'sc-root-'));
    writeFileSync(join(root, 'pnpm-workspace.yaml'), '');
    mkdirSync(join(root, 'certs'));
    mkdirSync(join(root, 'backend'));
    writeFileSync(join(root, 'certs', 'extra.pem'), rootCertificates[0]!);
    try {
      process.chdir(join(root, 'backend'));
      const { llm } = readLlmEnv({ APP_ENV: 'local', ...direct, LLM_CA_BUNDLE: 'certs/extra.pem' });
      expect(llm.caBundle).toEqual([join(realpathSync(root), 'certs', 'extra.pem')]);
    } finally {
      process.chdir(cwd);
    }
  });

  it('reads the LLM variables alone for the llm command', () => {
    const { appEnv, llm } = readLlmEnv({ APP_ENV: 'local', ...direct, LLM_PRESET: 'openai' });
    expect(appEnv).toBe('local');
    expect(llm.baseUrl).toBe('https://api.example.com');
    expect(() => readLlmEnv({ APP_ENV: 'local', OPENAI_API_KEY: 'sk' })).toThrow(ConfigError);
  });

  it('applies the preview rules', () => {
    const preview = { ...base, APP_ENV: 'preview', APP_ACCESS_CODE: longCode };
    expect(readEnv(preview)).toMatchObject({ host: '0.0.0.0', trustProxy: true, logLevel: 'info' });
    expect(readEnv({ ...preview, TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(readEnv({ ...base, TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(problems({ ...preview, TRUST_PROXY: 'yes' })).toContain('invalid-value:TRUST_PROXY');
    expect(problems({ ...preview, APP_ACCESS_CODE: 'short-code' })).toContain(
      'access-code-length:APP_ACCESS_CODE',
    );
    expect(problems({ ...preview, ...direct })).toEqual(
      expect.arrayContaining([
        'preview-fixture-only:LLM_TRANSPORT',
        'preview-no-provider:LLM_API_KEY',
      ]),
    );
  });

  it('applies the crest rules', () => {
    const crest = {
      ...base,
      ...direct,
      APP_ENV: 'crest',
      APP_ACCESS_CODE: longCode,
      JUDGE_ACCESS_CODE: `${longCode}j`,
      LLM_CA_BUNDLE: ca,
      LLM_BUDGET_USD: '10',
    };
    expect(readEnv(crest).llm.budgetUsd).toBe(10);
    expect(problems({ ...crest, LLM_TRANSPORT: 'fixture' })).toContain(
      'crest-direct-only:LLM_TRANSPORT',
    );
    expect(problems({ ...crest, JUDGE_ACCESS_CODE: '' })).toContain(
      'judge-code-required:JUDGE_ACCESS_CODE',
    );
    expect(problems({ ...crest, LLM_BUDGET_USD: '' })).toContain('direct-requires:LLM_BUDGET_USD');
  });
});
