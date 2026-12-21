import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { afterAll, describe, expect, it } from 'vitest';
import {
  AI_PROVIDER_VARIABLES,
  ConfigError,
  isProviderOrigin,
  loadConfig,
  trustList,
} from '../../../src/core/config/env.js';

// PLT-05 startup rules (module 01 §2.5, REPO §5): one test per row of the startup table, the CA trust list, the UR-3
// bounds, and the rule that a violation names the variable, never its value.

const dir = mkdtempSync(join(tmpdir(), 'sc-env-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A real CA certificate (one of Node's roots) as a PEM file, standing in for the mounted gateway CA bundle. */
const CA_FILE = join(dir, 'gateway-ca.pem');
writeFileSync(CA_FILE, `${rootCertificates[0]}\n`);
const NOT_PEM = join(dir, 'not-a-cert.pem');
writeFileSync(NOT_PEM, 'this is not a certificate\n');

const SESSION_SECRET = randomBytes(32).toString('base64');
const HOSTED_CODE = 'h'.repeat(24);
const SECRET_VALUES = [
  'sk-own-key-value',
  'https://gateway.example.test',
  SESSION_SECRET,
  HOSTED_CODE,
];
const ROUTES = JSON.stringify({
  fast: { primary: 'model-fast', fallback: null },
  critic: { primary: 'model-critic', fallback: null, reasoningEffort: 'medium' },
});

type Env = Record<string, string | undefined>;

function local(overrides: Env = {}): Env {
  return {
    APP_ENV: 'local',
    DATABASE_URL: 'postgres://systemcraft:secret@localhost:5432/systemcraft',
    APP_ACCESS_CODE: 'eight-ch',
    SESSION_SECRET,
    LLM_TRANSPORT: 'fixture',
    ...overrides,
  };
}

const localDirect = (overrides: Env = {}): Env =>
  local({
    LLM_TRANSPORT: 'direct',
    LLM_BASE_URL: 'https://api.openai.example',
    LLM_API_KEY: 'sk-own-key-value',
    LLM_MODEL_ROUTES: ROUTES,
    LLM_BUDGET_USD: '10',
    ...overrides,
  });

const preview = (overrides: Env = {}): Env =>
  local({ APP_ENV: 'preview', APP_ACCESS_CODE: HOSTED_CODE, ...overrides });

const crest = (overrides: Env = {}): Env =>
  local({
    APP_ENV: 'crest',
    APP_ACCESS_CODE: HOSTED_CODE,
    JUDGE_ACCESS_CODE: 'j'.repeat(24),
    LLM_TRANSPORT: 'direct',
    LLM_BASE_URL: 'https://gateway.example.test',
    LLM_API_KEY: 'sk-own-key-value',
    LLM_MODEL_ROUTES: ROUTES,
    LLM_CA_BUNDLE: CA_FILE,
    LLM_BUDGET_USD: '10',
    ...overrides,
  });

function violationsOf(env: Env): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      // No rule message ever carries a value (REPO §5): a secret could reach a log otherwise.
      for (const value of SECRET_VALUES) {
        expect(error.message).not.toContain(value);
      }
      return error.violations;
    }
    throw error;
  }
  return [];
}

describe('PLT-05 startup rules', () => {
  it('local with the fixture transport starts with simulated AI, API docs and the UR-3 defaults', () => {
    const config = loadConfig(local());
    expect(config).toMatchObject({
      appEnv: 'local',
      role: 'all',
      port: 3000,
      logLevel: 'debug',
      llm: { transport: 'fixture' },
      aiMode: 'simulated',
      judgeAccessCode: null,
      trustProxy: false,
      secureTransport: false,
      apiDocs: true,
      shutdownGraceMs: 10_000,
      rateLimits: { loginFailures: 5, aiJobs: 10, apiPerMin: 300 },
    });
    expect(config.computeThreads).toBeGreaterThanOrEqual(2);
    expect(config.sessionKey).toHaveLength(32);
  });

  it('local with direct and its own key starts with live AI (UR-1: a provider is configuration only)', () => {
    const config = loadConfig(localDirect({ LLM_TOKEN_PARAM: 'max_completion_tokens' }));
    expect(config.aiMode).toBe('live');
    expect(config.llm).toMatchObject({
      transport: 'direct',
      tokenParam: 'max_completion_tokens',
      apiKeyDemo: null,
      budgetUsd: 10,
      modelRoutes: { critic: { primary: 'model-critic', reasoningEffort: 'medium' } },
    });
  });

  it.each(AI_PROVIDER_VARIABLES)(
    'preview with %s refuses to start (the preview holds no key)',
    (name) => {
      expect(violationsOf(preview({ [name]: 'x' }))).toContain(
        `${name} must be absent when APP_ENV=preview (the preview holds no key)`,
      );
    },
  );

  it('preview refuses the direct transport', () => {
    expect(violationsOf(preview({ LLM_TRANSPORT: 'direct' }))).toContain(
      'LLM_TRANSPORT must be fixture when APP_ENV=preview (simulated AI only)',
    );
  });

  it('local with the fixture transport refuses any AI provider variable', () => {
    expect(violationsOf(local({ LLM_CA_BUNDLE: CA_FILE }))).toEqual([
      'LLM_CA_BUNDLE must be absent when LLM_TRANSPORT=fixture',
    ]);
  });

  it('crest starts with live AI, the judge code and no API docs behind the proxy', () => {
    const config = loadConfig(crest());
    expect(config).toMatchObject({
      appEnv: 'crest',
      aiMode: 'live',
      trustProxy: true,
      secureTransport: true,
      apiDocs: false,
      logLevel: 'info',
    });
    expect(config.judgeAccessCode).toHaveLength(24);
    expect(config.llm.transport === 'direct' && config.llm.caCertificates).toHaveLength(1);
  });

  it('crest without JUDGE_ACCESS_CODE refuses to start', () => {
    expect(violationsOf(crest({ JUDGE_ACCESS_CODE: undefined }))).toEqual([
      'JUDGE_ACCESS_CODE must be 20–128 characters on this APP_ENV',
    ]);
  });

  it('crest without LLM_CA_BUNDLE, or with a missing or unparseable CA file, refuses to start', () => {
    expect(violationsOf(crest({ LLM_CA_BUNDLE: undefined }))).toEqual([
      'LLM_CA_BUNDLE is required when LLM_TRANSPORT=direct on APP_ENV=crest',
    ]);
    expect(violationsOf(crest({ LLM_CA_BUNDLE: join(dir, 'absent.pem') }))).toEqual([
      'LLM_CA_BUNDLE: the file is missing or unreadable',
    ]);
    expect(violationsOf(crest({ LLM_CA_BUNDLE: `${CA_FILE},${NOT_PEM}` }))).toEqual([
      'LLM_CA_BUNDLE: file 2 contains no PEM certificate',
    ]);
  });

  it('crest refuses the fixture transport and a budget other than exactly 10', () => {
    expect(violationsOf(crest({ LLM_TRANSPORT: 'fixture' }))).toContain(
      'LLM_TRANSPORT must be direct when APP_ENV=crest',
    );
    expect(violationsOf(crest({ LLM_BUDGET_USD: undefined }))).toEqual([
      'LLM_BUDGET_USD is required when LLM_TRANSPORT=direct (exactly 10)',
    ]);
  });

  it.each([
    ['ending in /v1', 'https://api.openai.example/v1'],
    ['with a trailing slash', 'https://api.openai.example/'],
    ['over plain HTTP', 'http://api.openai.example'],
    ['to a raw address', 'https://10.0.0.5'],
    ['with credentials', 'https://user:pass@api.openai.example'],
  ])('LLM_BASE_URL %s refuses to start', (_case, url) => {
    expect(isProviderOrigin(url)).toBe(false);
    expect(violationsOf(localDirect({ LLM_BASE_URL: url }))).toEqual([
      'LLM_BASE_URL must be an HTTPS origin with a host name and no path, trailing slash or /v1',
    ]);
  });

  it('LLM_TOKEN_PARAM=foo and LLM_BUDGET_USD=11 refuse to start', () => {
    expect(violationsOf(localDirect({ LLM_TOKEN_PARAM: 'foo' }))).toEqual([
      'LLM_TOKEN_PARAM must be max_tokens or max_completion_tokens',
    ]);
    expect(violationsOf(local({ LLM_BUDGET_USD: '11' }))).toContain(
      'LLM_BUDGET_USD must be exactly 10 when set',
    );
  });

  it('direct refuses a missing key, routes or budget, and a demo key on local', () => {
    expect(
      violationsOf(
        localDirect({
          LLM_API_KEY: undefined,
          LLM_MODEL_ROUTES: undefined,
          LLM_BUDGET_USD: undefined,
        }),
      ),
    ).toEqual([
      'LLM_API_KEY is required when LLM_TRANSPORT=direct on APP_ENV=local',
      'LLM_MODEL_ROUTES is required when LLM_TRANSPORT=direct on APP_ENV=local',
      'LLM_BUDGET_USD is required when LLM_TRANSPORT=direct (exactly 10)',
    ]);
    expect(violationsOf(localDirect({ LLM_API_KEY_DEMO: 'sk-own-key-value' }))).toEqual([
      'LLM_API_KEY_DEMO must be absent when APP_ENV=local (only T1 may hold a demo key)',
    ]);
  });

  it('LLM_MODEL_ROUTES must be keyed by task profile', () => {
    const rule = violationsOf(
      localDirect({ LLM_MODEL_ROUTES: '{"extract":{"primary":"m","fallback":null}}' }),
    );
    expect(rule).toHaveLength(1);
    expect(rule[0]).toMatch(/^LLM_MODEL_ROUTES must be JSON/);
    expect(violationsOf(localDirect({ LLM_MODEL_ROUTES: 'not json' }))[0]).toMatch(
      /^LLM_MODEL_ROUTES/,
    );
  });

  it('refuses the retired provider variables, naming their replacement', () => {
    expect(
      violationsOf(local({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-own-key-value' })),
    ).toEqual([
      'LLM_PROVIDER is retired; use LLM_BASE_URL (the endpoint decides the provider)',
      'OPENAI_API_KEY is retired; use LLM_API_KEY',
    ]);
    expect(violationsOf(local({ MODEL_ROUTES: '{}' }))[0]).toMatch(
      /^MODEL_ROUTES is retired; use LLM_MODEL_ROUTES/,
    );
  });

  it('refuses NODE_TLS_REJECT_UNAUTHORIZED=0: TLS verification is never disabled', () => {
    expect(violationsOf(local({ NODE_TLS_REJECT_UNAUTHORIZED: '0' }))[0]).toMatch(
      /^NODE_TLS_REJECT_UNAUTHORIZED=0 is refused/,
    );
  });

  it('refuses APP_ENV=spike (probe only), unknown environments and the extended ROLE split', () => {
    expect(violationsOf(local({ APP_ENV: 'spike' }))[0]).toMatch(/tools\/probe/);
    expect(violationsOf(local({ APP_ENV: 'staging' }))).toEqual([
      'APP_ENV must be one of local, preview, crest',
    ]);
    expect(violationsOf(local({ ROLE: 'worker' }))[0]).toMatch(
      /^ROLE=api and ROLE=worker are the extended split/,
    );
  });

  it('holds access codes, the session secret and a judge code outside T1 to their rules', () => {
    expect(violationsOf(preview({ APP_ACCESS_CODE: 'short-but-8' }))).toEqual([
      'APP_ACCESS_CODE must be 20–128 characters on this APP_ENV',
    ]);
    expect(violationsOf(local({ SESSION_SECRET: randomBytes(16).toString('base64') }))[0]).toMatch(
      /^SESSION_SECRET must be base64 that decodes to exactly 32 bytes/,
    );
    expect(violationsOf(local({ JUDGE_ACCESS_CODE: HOSTED_CODE }))).toEqual([
      'JUDGE_ACCESS_CODE must be absent when APP_ENV=local (T1 only)',
    ]);
    expect(violationsOf(local({ DATABASE_URL: 'mysql://x' }))).toEqual([
      'DATABASE_URL is required and must be a postgres:// URL',
    ]);
  });

  it.each([
    ['SHUTDOWN_GRACE_MS', '999', 'SHUTDOWN_GRACE_MS must be an integer from 1000 to 30000'],
    ['SHUTDOWN_GRACE_MS', '30001', 'SHUTDOWN_GRACE_MS must be an integer from 1000 to 30000'],
    ['COMPUTE_THREADS', '1', 'COMPUTE_THREADS must be an integer from 2 to 64'],
    [
      'RATE_LIMIT_LOGIN_FAILURES',
      '51',
      'RATE_LIMIT_LOGIN_FAILURES must be an integer from 1 to 50',
    ],
    ['RATE_LIMIT_AI_JOBS', '0', 'RATE_LIMIT_AI_JOBS must be an integer from 1 to 30'],
    ['RATE_LIMIT_API_PER_MIN', '59', 'RATE_LIMIT_API_PER_MIN must be an integer from 60 to 1200'],
    ['SHUTDOWN_GRACE_MS', '5s', 'SHUTDOWN_GRACE_MS must be an integer from 1000 to 30000'],
  ])('UR-3: %s=%s is out of bounds', (name, value, rule) => {
    expect(violationsOf(local({ [name]: value }))).toEqual([rule]);
  });

  it('UR-3: in-bounds tunables are applied', () => {
    expect(
      loadConfig(
        local({ SHUTDOWN_GRACE_MS: '15000', COMPUTE_THREADS: '4', RATE_LIMIT_API_PER_MIN: '600' }),
      ),
    ).toMatchObject({ shutdownGraceMs: 15_000, computeThreads: 4, rateLimits: { apiPerMin: 600 } });
  });
});

describe('PLT-05 CA bundle', () => {
  it('the trust list is every Node default root plus the extra certificates, never instead of them', () => {
    const extra = ['-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----'];
    const list = trustList(extra);
    expect(list).toEqual(expect.arrayContaining([...rootCertificates]));
    expect(list).toHaveLength(rootCertificates.length + 1);
    expect(list.at(-1)).toBe(extra[0]);
  });
});
