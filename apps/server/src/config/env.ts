import { accessSync, constants } from 'node:fs';
import { hostname } from 'node:os';
import { z } from 'zod';
import { AppEnv, ServerRole, isSlug, type AiMode } from '@systemcraft/domain';

// REPO-AND-STANDARDS §5 variables and the DEV-4 §3.8 startup rules. A violation names the variable and the rule;
// values are never printed, because several of them are secrets. The LLM rules match packages/llm's config.ts:
// LLM_PROVIDER picks where LLM_TRANSPORT=direct goes, the organisers' gateway (crest, only on APP_ENV=crest here) or
// the OpenAI API with a developer's own key (openai, only on APP_ENV=local); preview stays fixture-only.

const GATEWAY_VARIABLES = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_API_KEY_DEMO',
  'MODEL_ROUTES',
  'NODE_EXTRA_CA_CERTS',
] as const;
const OPENAI_VARIABLES = ['OPENAI_API_KEY', 'OPENAI_MODEL_ROUTES'] as const;
const ACCESS_CODE_MIN = 8;
const ACCESS_CODE_MAX = 128;
/** DEV-4 §3.8: preview and T1 use at least 20 random characters. */
const ACCESS_CODE_MIN_HOSTED = 20;
const SESSION_KEY_BYTES = 32;
/** A§10.2: the team shares one $10 budget, and BudgetSummary pins limitMicroUsd to 10,000,000 (CONTRACTS §3.8). */
const LLM_BUDGET_USD = 10;

const present = (value: string | undefined): value is string => value !== undefined && value !== '';

const RawEnv = z.object({
  APP_ENV: z.string().optional(),
  ROLE: z.string().optional(),
  PORT: z.string().optional(),
  LOG_LEVEL: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  APP_ACCESS_CODE: z.string().optional(),
  JUDGE_ACCESS_CODE: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  LLM_TRANSPORT: z.string().optional(),
  LLM_PROVIDER: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL_ROUTES: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_API_KEY_DEMO: z.string().optional(),
  MODEL_ROUTES: z.string().optional(),
  NODE_EXTRA_CA_CERTS: z.string().optional(),
  LLM_BUDGET_USD: z.string().optional(),
  REVIEW_AUTORUN: z.string().optional(),
  HOST_ID: z.string().optional(),
});
type RawEnv = z.infer<typeof RawEnv>;

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
type LogLevel = (typeof LOG_LEVELS)[number];

export type AppConfig = {
  appEnv: AppEnv;
  role: ServerRole;
  port: number;
  logLevel: LogLevel;
  databaseUrl: string;
  teamAccessCode: string;
  /** Only on crest. */
  judgeAccessCode: string | null;
  sessionKey: Buffer;
  llmTransport: 'fixture' | 'direct';
  /** Where direct calls go: the gateway on crest, the OpenAI API (a developer's own key) on local; null on fixture. */
  llmProvider: 'crest' | 'openai' | null;
  aiMode: AiMode;
  reviewAutoRun: boolean;
  hostId: string;
  /** DEV-4 §3.1: only behind Caddy, the single ingress on preview and crest. */
  trustProxy: boolean;
  /** HSTS and the Secure cookie flag are off only on local. */
  secureTransport: boolean;
  /** Swagger UI at /docs exists on local and preview only. */
  apiDocs: boolean;
};

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(readonly violations: readonly string[]) {
    super(`Configuration rejected:\n${violations.map((rule) => `  - ${rule}`).join('\n')}`);
  }
}

function decodeSessionKey(value: string | undefined): Buffer | null {
  if (!present(value) || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return null;
  }
  const key = Buffer.from(value, 'base64');
  return key.length === SESSION_KEY_BYTES ? key : null;
}

function checkAccessCode(
  name: 'APP_ACCESS_CODE' | 'JUDGE_ACCESS_CODE',
  value: string | undefined,
  minimum: number,
  violations: string[],
): void {
  const length = value?.length ?? 0;
  if (length < minimum || length > ACCESS_CODE_MAX) {
    violations.push(`${name} must be ${minimum}–${ACCESS_CODE_MAX} characters on this APP_ENV`);
  }
}

function checkRoutes(
  name: 'MODEL_ROUTES' | 'OPENAI_MODEL_ROUTES',
  value: string | undefined,
  violations: string[],
): void {
  if (!present(value)) {
    return;
  }
  try {
    const routes: unknown = JSON.parse(value);
    if (typeof routes !== 'object' || routes === null || Array.isArray(routes)) {
      violations.push(`${name} must be a JSON object of task → { primary, fallback }`);
    }
  } catch {
    violations.push(`${name} must be valid JSON`);
  }
}

/** Local may call the OpenAI API with a developer's own key, never the team's gateway (DEV-3 §1, A§4.7). */
function checkLocalLlm(raw: RawEnv, violations: string[]): void {
  if (raw.LLM_PROVIDER === 'crest') {
    violations.push(
      'LLM_PROVIDER=crest needs an approved Crest host: APP_ENV=crest (the probe uses spike)',
    );
  }
  if (raw.LLM_TRANSPORT === 'fixture') {
    return;
  }
  if (raw.LLM_TRANSPORT !== 'direct') {
    violations.push('LLM_TRANSPORT must be fixture or direct when APP_ENV=local');
    return;
  }
  if (raw.LLM_PROVIDER !== 'openai') {
    violations.push(
      'LLM_TRANSPORT=direct on APP_ENV=local needs LLM_PROVIDER=openai and your own OPENAI_API_KEY',
    );
  }
  for (const name of OPENAI_VARIABLES) {
    if (!present(raw[name])) {
      violations.push(`${name} is required when LLM_PROVIDER=openai`);
    }
  }
  checkRoutes('OPENAI_MODEL_ROUTES', raw.OPENAI_MODEL_ROUTES, violations);
}

function checkGateway(raw: RawEnv, violations: string[]): void {
  for (const name of [
    'LLM_BASE_URL',
    'LLM_API_KEY',
    'MODEL_ROUTES',
    'NODE_EXTRA_CA_CERTS',
  ] as const) {
    if (!present(raw[name])) {
      violations.push(`${name} is required when APP_ENV=crest`);
    }
  }
  if (present(raw.LLM_BASE_URL)) {
    const url = URL.parse(raw.LLM_BASE_URL);
    const originOnly =
      url !== null &&
      url.protocol === 'https:' &&
      !raw.LLM_BASE_URL.endsWith('/') &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === '';
    if (!originOnly) {
      violations.push('LLM_BASE_URL must be an HTTPS origin with no path, trailing slash or /v1');
    }
  }
  checkRoutes('MODEL_ROUTES', raw.MODEL_ROUTES, violations);
  if (present(raw.NODE_EXTRA_CA_CERTS)) {
    try {
      accessSync(raw.NODE_EXTRA_CA_CERTS, constants.R_OK);
    } catch {
      violations.push('NODE_EXTRA_CA_CERTS must name a readable CA bundle file');
    }
  }
  if (!present(raw.LLM_BUDGET_USD)) {
    violations.push(
      `LLM_BUDGET_USD is required when APP_ENV=crest and must be exactly ${LLM_BUDGET_USD}`,
    );
  }
}

/** When present on any APP_ENV, the budget is the team's whole $10 (DEV-4 §3.7). */
function checkBudget(raw: RawEnv, violations: string[]): void {
  if (present(raw.LLM_BUDGET_USD) && Number(raw.LLM_BUDGET_USD) !== LLM_BUDGET_USD) {
    violations.push(`LLM_BUDGET_USD must be exactly ${LLM_BUDGET_USD}`);
  }
}

/** Parses and checks the environment; throws ConfigError listing every violated rule. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const raw = RawEnv.parse(env);
  const violations: string[] = [];

  if (raw.APP_ENV === 'spike') {
    throw new ConfigError([
      'APP_ENV=spike is accepted only by tools/probe; the server refuses to start',
    ]);
  }
  const appEnv = AppEnv.safeParse(raw.APP_ENV);
  if (!appEnv.success) {
    throw new ConfigError(['APP_ENV must be one of local, preview, crest']);
  }
  const hosted = appEnv.data !== 'local';

  const role = ServerRole.safeParse(raw.ROLE ?? 'all');
  if (!role.success) {
    violations.push('ROLE must be one of all, api, worker');
  }
  const port = Number(raw.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    violations.push('PORT must be an integer from 1 to 65535');
  }
  const logLevel = raw.LOG_LEVEL ?? 'info';
  const isLogLevel = (value: string): value is LogLevel =>
    (LOG_LEVELS as readonly string[]).includes(value);
  if (!isLogLevel(logLevel)) {
    violations.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }
  if (!present(raw.DATABASE_URL)) {
    violations.push('DATABASE_URL is required');
  }
  checkAccessCode(
    'APP_ACCESS_CODE',
    raw.APP_ACCESS_CODE,
    hosted ? ACCESS_CODE_MIN_HOSTED : ACCESS_CODE_MIN,
    violations,
  );
  const sessionKey = decodeSessionKey(raw.SESSION_SECRET);
  if (sessionKey === null) {
    violations.push(
      `SESSION_SECRET must be base64 that decodes to exactly ${SESSION_KEY_BYTES} bytes`,
    );
  }
  const reviewAutoRun = raw.REVIEW_AUTORUN ?? 'true';
  if (reviewAutoRun !== 'true' && reviewAutoRun !== 'false') {
    violations.push('REVIEW_AUTORUN must be true or false');
  }
  const hostId = raw.HOST_ID ?? hostname().toLowerCase();
  if (present(raw.HOST_ID) && !isSlug(raw.HOST_ID)) {
    violations.push('HOST_ID must be a slug ([a-z][a-z0-9_-]{0,39})');
  }
  if (
    raw.LLM_PROVIDER !== undefined &&
    raw.LLM_PROVIDER !== 'crest' &&
    raw.LLM_PROVIDER !== 'openai'
  ) {
    violations.push('LLM_PROVIDER must be crest or openai');
  }

  if (appEnv.data === 'crest') {
    if (raw.LLM_TRANSPORT !== 'direct') {
      violations.push('LLM_TRANSPORT must be direct when APP_ENV=crest');
    }
    if (raw.LLM_PROVIDER === 'openai') {
      violations.push('LLM_PROVIDER=openai is for local testing; APP_ENV=crest uses the gateway');
    }
    for (const name of OPENAI_VARIABLES) {
      if (raw[name] !== undefined) {
        violations.push(`${name} must be absent when APP_ENV=crest`);
      }
    }
    checkGateway(raw, violations);
    checkAccessCode('JUDGE_ACCESS_CODE', raw.JUDGE_ACCESS_CODE, ACCESS_CODE_MIN_HOSTED, violations);
  } else {
    if (appEnv.data === 'local') {
      checkLocalLlm(raw, violations);
    } else {
      if (raw.LLM_TRANSPORT !== 'fixture') {
        violations.push(`LLM_TRANSPORT must be fixture when APP_ENV=${appEnv.data}`);
      }
      for (const name of [...OPENAI_VARIABLES, 'LLM_PROVIDER'] as const) {
        if (raw[name] !== undefined) {
          violations.push(`${name} must be absent when APP_ENV=${appEnv.data}`);
        }
      }
    }
    for (const name of GATEWAY_VARIABLES) {
      if (raw[name] !== undefined) {
        violations.push(`${name} must be absent when APP_ENV=${appEnv.data}`);
      }
    }
    if (raw.JUDGE_ACCESS_CODE !== undefined) {
      violations.push(`JUDGE_ACCESS_CODE must be absent when APP_ENV=${appEnv.data}`);
    }
  }
  checkBudget(raw, violations);

  if (violations.length > 0 || !role.success || sessionKey === null || !isLogLevel(logLevel)) {
    throw new ConfigError(violations);
  }
  const llmTransport =
    appEnv.data === 'crest' || (appEnv.data === 'local' && raw.LLM_TRANSPORT === 'direct')
      ? 'direct'
      : 'fixture';
  const llmProvider =
    llmTransport === 'fixture' ? null : appEnv.data === 'crest' ? 'crest' : 'openai';
  return {
    appEnv: appEnv.data,
    role: role.data,
    port,
    logLevel,
    databaseUrl: raw.DATABASE_URL ?? '',
    teamAccessCode: raw.APP_ACCESS_CODE ?? '',
    judgeAccessCode: appEnv.data === 'crest' ? (raw.JUDGE_ACCESS_CODE ?? null) : null,
    sessionKey,
    llmTransport,
    llmProvider,
    aiMode: llmTransport === 'direct' ? 'live' : 'simulated',
    reviewAutoRun: reviewAutoRun === 'true',
    hostId,
    trustProxy: hosted,
    secureTransport: hosted,
    apiDocs: appEnv.data !== 'crest',
  };
}
