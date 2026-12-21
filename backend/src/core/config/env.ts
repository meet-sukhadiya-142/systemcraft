import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { availableParallelism, hostname } from 'node:os';
import { rootCertificates } from 'node:tls';
import { AppEnv, isSlug, type AiMode, type ServerRole } from '@systemcraft/domain';

// REPO-AND-STANDARDS §5 and the startup rules of module 01 §2.5 (ARCHITECTURE §4.7). Every rule is a named check run
// before anything listens; a violation names the rule and the variable, never the value, because several values are
// secrets. The rest of the server reads parsed values from AppConfig and never reads process.env itself (PLT-05).

/** The one AI provider variable set (UR-1): pointing at the Crest gateway or at OpenAI is configuration only. */
export const AI_PROVIDER_VARIABLES = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_API_KEY_DEMO',
  'LLM_MODEL_ROUTES',
  'LLM_CA_BUNDLE',
  'LLM_TOKEN_PARAM',
] as const;
type AiProviderVariable = (typeof AI_PROVIDER_VARIABLES)[number];

/** Replaced by the single set; a stale env file fails fast with the replacement named (REPO §5). */
const RETIRED_VARIABLES: Readonly<Record<string, string>> = {
  LLM_PROVIDER: 'LLM_BASE_URL (the endpoint decides the provider)',
  OPENAI_API_KEY: 'LLM_API_KEY',
  OPENAI_MODEL_ROUTES: 'LLM_MODEL_ROUTES',
  MODEL_ROUTES: 'LLM_MODEL_ROUTES (keyed by task profile: fast, design, explain, critic)',
};

export const TASK_PROFILES = ['fast', 'design', 'explain', 'critic'] as const;
export type TaskProfile = (typeof TASK_PROFILES)[number];
export type ModelRoute = {
  primary: string | null;
  fallback: string | null;
  reasoningEffort?: 'low' | 'medium' | 'high';
};
export type ModelRoutes = Partial<Record<TaskProfile, ModelRoute>>;

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const ACCESS_CODE_MIN = 8;
const ACCESS_CODE_MIN_HOSTED = 20;
const ACCESS_CODE_MAX = 128;
const SESSION_KEY_BYTES = 32;
/** A§10.2: the team shares one $10 budget (BudgetSummary pins the limit to 10,000,000 micro-USD). */
export const LLM_BUDGET_USD = 10;

/** UR-3 tunables of module 01 §1.5: default and inclusive bounds. */
export const TUNABLES = {
  SHUTDOWN_GRACE_MS: { default: 10_000, min: 1_000, max: 30_000 },
  COMPUTE_THREADS: {
    default: Math.min(64, Math.max(2, availableParallelism() - 1)),
    min: 2,
    max: 64,
  },
  RATE_LIMIT_LOGIN_FAILURES: { default: 5, min: 1, max: 50 },
  RATE_LIMIT_AI_JOBS: { default: 10, min: 1, max: 30 },
  RATE_LIMIT_API_PER_MIN: { default: 300, min: 60, max: 1_200 },
  LLM_DISCOVERY_RETRY_SEC: { default: 60, min: 10, max: 600 },
  LLM_CHECK_TIMEOUT_SEC: { default: 10, min: 2, max: 30 },
} as const;
type Tunable = keyof typeof TUNABLES;

export type LlmConfig =
  | { transport: 'fixture' }
  | {
      transport: 'direct';
      /** HTTPS origin; the SDK appends /v1. Never sent to the browser or logged. */
      baseUrl: string;
      apiKey: string;
      apiKeyDemo: string | null;
      modelRoutes: ModelRoutes;
      /** Extra CA certificates (PEM, one per entry), added to Node's roots by trustList(), never replacing them. */
      caCertificates: string[];
      tokenParam: 'max_tokens' | 'max_completion_tokens';
      budgetUsd: number;
      discoveryRetrySec: number;
      checkTimeoutSec: number;
    };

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
  /** Lease owner prefix (`hostId:bootId`) for boot reclaim. */
  hostId: string;
  reviewAutoRun: boolean;
  llm: LlmConfig;
  aiMode: AiMode;
  /** Only behind Caddy, the single ingress on preview and crest, so rate limits see the client IP. */
  trustProxy: boolean;
  /** HSTS and the Secure cookie flag are off only on local. */
  secureTransport: boolean;
  /** Swagger UI at /docs exists on local and preview only. */
  apiDocs: boolean;
  shutdownGraceMs: number;
  computeThreads: number;
  rateLimits: { loginFailures: number; aiJobs: number; apiPerMin: number };
};

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(readonly violations: readonly string[]) {
    super(`Configuration rejected:\n${violations.map((rule) => `  - ${rule}`).join('\n')}`);
  }
}

type Env = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined): value is string => value !== undefined && value !== '';

function integerSetting(env: Env, name: Tunable, violations: string[]): number {
  const { default: fallback, min, max } = TUNABLES[name];
  const raw = env[name];
  if (!present(raw)) {
    return fallback;
  }
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    violations.push(`${name} must be an integer from ${min} to ${max}`);
    return fallback;
  }
  return value;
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
  const length = value === undefined ? 0 : [...value].length;
  if (length < minimum || length > ACCESS_CODE_MAX) {
    violations.push(`${name} must be ${minimum}–${ACCESS_CODE_MAX} characters on this APP_ENV`);
  }
}

/** The default HOST_ID: the hostname as a slug, so the lease owner stays valid on any machine. */
function defaultHostId(): string {
  const slug = hostname()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 40);
  return isSlug(slug) ? slug : 'host';
}

/** An HTTPS origin with a host name: no credentials, path, trailing slash, `/v1`, query or fragment. */
export function isProviderOrigin(value: string): boolean {
  const url = URL.parse(value);
  return (
    url !== null &&
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.hostname !== '' &&
    isIP(url.hostname.replace(/^\[|\]$/g, '')) === 0 &&
    url.pathname === '/' &&
    !value.endsWith('/') &&
    url.search === '' &&
    url.hash === ''
  );
}

function parseRoutes(value: string, violations: string[]): ModelRoutes {
  const rule =
    'LLM_MODEL_ROUTES must be JSON: { "<fast|design|explain|critic>": { "primary": "<model>" | null, "fallback": "<model>" | null, "reasoningEffort"?: "low" | "medium" | "high" } }';
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    violations.push(rule);
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    violations.push(rule);
    return {};
  }
  const routes: ModelRoutes = {};
  const isModel = (model: unknown): model is string | null =>
    model === null || (typeof model === 'string' && model.trim() !== '');
  for (const [profile, route] of Object.entries(parsed)) {
    const known = (TASK_PROFILES as readonly string[]).includes(profile);
    const shape =
      typeof route === 'object' &&
      route !== null &&
      !Array.isArray(route) &&
      Object.keys(route).every((key) => ['primary', 'fallback', 'reasoningEffort'].includes(key));
    if (!known || !shape) {
      violations.push(rule);
      return {};
    }
    const { primary, fallback, reasoningEffort } = route as Record<string, unknown>;
    if (
      !isModel(primary) ||
      !isModel(fallback) ||
      (reasoningEffort !== undefined &&
        reasoningEffort !== 'low' &&
        reasoningEffort !== 'medium' &&
        reasoningEffort !== 'high')
    ) {
      violations.push(rule);
      return {};
    }
    routes[profile as TaskProfile] = {
      primary,
      fallback,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    };
  }
  return routes;
}

const PEM_BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

/** Every certificate in the comma-separated PEM files; a missing, unreadable or unparseable file is a violation. */
function readCaBundle(value: string, violations: string[]): string[] {
  const certificates: string[] = [];
  const paths = value.split(',').map((path) => path.trim());
  for (const [index, path] of paths.entries()) {
    const which = paths.length === 1 ? 'the file' : `file ${index + 1}`;
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      violations.push(`LLM_CA_BUNDLE: ${which} is missing or unreadable`);
      continue;
    }
    const blocks = text.match(PEM_BLOCK) ?? [];
    try {
      for (const block of blocks) {
        new X509Certificate(block);
      }
    } catch {
      violations.push(`LLM_CA_BUNDLE: ${which} contains a certificate that does not parse`);
      continue;
    }
    if (blocks.length === 0) {
      violations.push(`LLM_CA_BUNDLE: ${which} contains no PEM certificate`);
      continue;
    }
    certificates.push(...blocks);
  }
  return certificates;
}

/**
 * The TLS trust for direct transports: Node's default roots PLUS the extra CA certificates. Passing `ca` alone would
 * replace the trust store and break public hosts, so the two are always combined; verification is never disabled.
 */
export function trustList(extraCertificates: readonly string[]): string[] {
  return [...rootCertificates, ...extraCertificates];
}

function checkAiProvider(env: Env, appEnv: AppEnv, violations: string[]): LlmConfig {
  const transport = env['LLM_TRANSPORT'] ?? 'fixture';
  if (transport !== 'fixture' && transport !== 'direct') {
    violations.push('LLM_TRANSPORT must be fixture or direct');
    return { transport: 'fixture' };
  }
  if (appEnv === 'preview' && transport !== 'fixture') {
    violations.push('LLM_TRANSPORT must be fixture when APP_ENV=preview (simulated AI only)');
  }
  if (appEnv === 'crest' && transport !== 'direct') {
    violations.push('LLM_TRANSPORT must be direct when APP_ENV=crest');
  }
  const budget = env['LLM_BUDGET_USD'];
  if (present(budget) && Number(budget) !== LLM_BUDGET_USD) {
    violations.push(`LLM_BUDGET_USD must be exactly ${LLM_BUDGET_USD} when set`);
  }

  if (transport === 'fixture' || appEnv === 'preview') {
    const where =
      appEnv === 'preview' ? 'APP_ENV=preview (the preview holds no key)' : 'LLM_TRANSPORT=fixture';
    for (const name of AI_PROVIDER_VARIABLES) {
      if (env[name] !== undefined) {
        violations.push(`${name} must be absent when ${where}`);
      }
    }
    return { transport: 'fixture' };
  }

  const required: AiProviderVariable[] =
    appEnv === 'crest'
      ? ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL_ROUTES', 'LLM_CA_BUNDLE']
      : ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL_ROUTES'];
  for (const name of required) {
    if (!present(env[name])) {
      violations.push(`${name} is required when LLM_TRANSPORT=direct on APP_ENV=${appEnv}`);
    }
  }
  if (!present(budget)) {
    violations.push(
      `LLM_BUDGET_USD is required when LLM_TRANSPORT=direct (exactly ${LLM_BUDGET_USD})`,
    );
  }
  if (appEnv === 'local' && env['LLM_API_KEY_DEMO'] !== undefined) {
    violations.push(
      'LLM_API_KEY_DEMO must be absent when APP_ENV=local (only T1 may hold a demo key)',
    );
  }
  const baseUrl = env['LLM_BASE_URL'] ?? '';
  if (present(baseUrl) && !isProviderOrigin(baseUrl)) {
    violations.push(
      'LLM_BASE_URL must be an HTTPS origin with a host name and no path, trailing slash or /v1',
    );
  }
  const tokenParam = env['LLM_TOKEN_PARAM'] ?? 'max_tokens';
  if (tokenParam !== 'max_tokens' && tokenParam !== 'max_completion_tokens') {
    violations.push('LLM_TOKEN_PARAM must be max_tokens or max_completion_tokens');
  }
  const caBundle = env['LLM_CA_BUNDLE'];
  return {
    transport: 'direct',
    baseUrl,
    apiKey: env['LLM_API_KEY'] ?? '',
    apiKeyDemo: present(env['LLM_API_KEY_DEMO']) ? env['LLM_API_KEY_DEMO'] : null,
    modelRoutes: present(env['LLM_MODEL_ROUTES'])
      ? parseRoutes(env['LLM_MODEL_ROUTES'], violations)
      : {},
    caCertificates: present(caBundle) ? readCaBundle(caBundle, violations) : [],
    tokenParam: tokenParam === 'max_completion_tokens' ? tokenParam : 'max_tokens',
    budgetUsd: LLM_BUDGET_USD,
    discoveryRetrySec: integerSetting(env, 'LLM_DISCOVERY_RETRY_SEC', violations),
    checkTimeoutSec: integerSetting(env, 'LLM_CHECK_TIMEOUT_SEC', violations),
  };
}

/** Parses and checks the environment; throws ConfigError listing every violated rule. */
export function loadConfig(env: Env = process.env): AppConfig {
  const violations: string[] = [];

  if (env['APP_ENV'] === 'spike') {
    throw new ConfigError([
      'APP_ENV=spike is accepted only by tools/probe; the server refuses to start',
    ]);
  }
  const appEnvParsed = AppEnv.safeParse(env['APP_ENV']);
  if (!appEnvParsed.success) {
    throw new ConfigError(['APP_ENV must be one of local, preview, crest']);
  }
  const appEnv = appEnvParsed.data;
  const hosted = appEnv !== 'local';

  for (const [name, replacement] of Object.entries(RETIRED_VARIABLES)) {
    if (env[name] !== undefined) {
      violations.push(`${name} is retired; use ${replacement}`);
    }
  }
  if (env['NODE_TLS_REJECT_UNAUTHORIZED'] === '0') {
    violations.push(
      'NODE_TLS_REJECT_UNAUTHORIZED=0 is refused: TLS verification is never disabled (add a CA with LLM_CA_BUNDLE)',
    );
  }

  const role = env['ROLE'] ?? 'all';
  if (role !== 'all') {
    violations.push(
      role === 'api' || role === 'worker'
        ? 'ROLE=api and ROLE=worker are the extended split (OPS-01, not built yet); the core release runs ROLE=all'
        : 'ROLE must be one of all, api, worker',
    );
  }
  const portText = env['PORT'] ?? '3000';
  const port = /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    violations.push('PORT must be an integer from 1 to 65535');
  }
  const logLevel = env['LOG_LEVEL'] ?? (appEnv === 'local' ? 'debug' : 'info');
  const isLogLevel = (value: string): value is LogLevel =>
    (LOG_LEVELS as readonly string[]).includes(value);
  if (!isLogLevel(logLevel)) {
    violations.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }
  const databaseUrl = env['DATABASE_URL'] ?? '';
  const parsedDbUrl = URL.parse(databaseUrl);
  if (
    parsedDbUrl === null ||
    (parsedDbUrl.protocol !== 'postgres:' && parsedDbUrl.protocol !== 'postgresql:')
  ) {
    violations.push('DATABASE_URL is required and must be a postgres:// URL');
  }
  checkAccessCode(
    'APP_ACCESS_CODE',
    env['APP_ACCESS_CODE'],
    hosted ? ACCESS_CODE_MIN_HOSTED : ACCESS_CODE_MIN,
    violations,
  );
  if (appEnv === 'crest') {
    checkAccessCode(
      'JUDGE_ACCESS_CODE',
      env['JUDGE_ACCESS_CODE'],
      ACCESS_CODE_MIN_HOSTED,
      violations,
    );
  } else if (env['JUDGE_ACCESS_CODE'] !== undefined) {
    violations.push(`JUDGE_ACCESS_CODE must be absent when APP_ENV=${appEnv} (T1 only)`);
  }
  const sessionKey = decodeSessionKey(env['SESSION_SECRET']);
  if (sessionKey === null) {
    violations.push(
      `SESSION_SECRET must be base64 that decodes to exactly ${SESSION_KEY_BYTES} bytes (openssl rand -base64 32)`,
    );
  }
  const reviewAutoRun = env['REVIEW_AUTORUN'] ?? 'true';
  if (reviewAutoRun !== 'true' && reviewAutoRun !== 'false') {
    violations.push('REVIEW_AUTORUN must be true or false');
  }
  const hostIdRaw = env['HOST_ID'];
  if (present(hostIdRaw) && !isSlug(hostIdRaw)) {
    violations.push('HOST_ID must be a slug ([a-z][a-z0-9_-]{0,39})');
  }
  const llm = checkAiProvider(env, appEnv, violations);
  const shutdownGraceMs = integerSetting(env, 'SHUTDOWN_GRACE_MS', violations);
  const computeThreads = integerSetting(env, 'COMPUTE_THREADS', violations);
  const rateLimits = {
    loginFailures: integerSetting(env, 'RATE_LIMIT_LOGIN_FAILURES', violations),
    aiJobs: integerSetting(env, 'RATE_LIMIT_AI_JOBS', violations),
    apiPerMin: integerSetting(env, 'RATE_LIMIT_API_PER_MIN', violations),
  };

  if (violations.length > 0 || sessionKey === null || !isLogLevel(logLevel)) {
    throw new ConfigError(violations);
  }
  return {
    appEnv,
    role: 'all',
    port,
    logLevel,
    databaseUrl,
    teamAccessCode: env['APP_ACCESS_CODE'] ?? '',
    judgeAccessCode: appEnv === 'crest' ? (env['JUDGE_ACCESS_CODE'] ?? null) : null,
    sessionKey,
    hostId: present(hostIdRaw) ? hostIdRaw : defaultHostId(),
    reviewAutoRun: reviewAutoRun === 'true',
    llm,
    aiMode: llm.transport === 'direct' ? 'live' : 'simulated',
    trustProxy: hosted,
    secureTransport: hosted,
    apiDocs: appEnv !== 'crest',
    shutdownGraceMs,
    computeThreads,
    rateLimits,
  };
}
