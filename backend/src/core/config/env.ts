import { hkdfSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { availableParallelism, hostname } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import {
  CaBundleError,
  parseRoutesOverride,
  PRESET_NAMES,
  presetDefaults,
  type PresetName,
  type ProviderConfig,
  readCaBundle,
  type EffortRoutes,
  type TokenParam,
} from '@systemcraft/llm';
import { z } from 'zod';

// PLT-05 · Platform §1.5 and §2.5: the only place that reads process.env. Each startup rule has a name;
// a violation reports the rule and the variable, never the value.

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
const RETIRED = ['LLM_PROVIDER', 'OPENAI_API_KEY', 'OPENAI_MODEL_ROUTES', 'MODEL_ROUTES'] as const;
const AI_PROVIDER_VARS = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_API_KEY_DEMO',
  'LLM_MODEL_ROUTES',
  'LLM_CA_BUNDLE',
  'LLM_TOKEN_PARAM',
] as const;
/** Where the T1 Compose overlay mounts the Crest CA bundle; never valid on a laptop (P-6). */
export const GATEWAY_CA_MOUNT = '/run/secrets/gateway-ca.pem';

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const appEnv = z.enum(['local', 'preview', 'crest']);

// Module 09 §1.5. LLM_PRESET picks the provider type's non-secret defaults; explicit LLM_* values override them.
const llmShape = {
  LLM_TRANSPORT: z.enum(['fixture', 'direct']).default('fixture'),
  LLM_PRESET: z.enum(PRESET_NAMES).default('crest'),
  LLM_BASE_URL: z
    .url({ protocol: /^https$/ })
    .refine((value) => new URL(value).pathname === '/' && !value.endsWith('/'), {
      message: 'must be an HTTPS origin with no path, trailing slash or /v1',
    })
    .optional(),
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_API_KEY_DEMO: z.string().min(1).optional(),
  LLM_MODEL_ROUTES: z
    .string()
    .refine(
      (value) => parseRoutesOverride(value) !== null,
      'must be a JSON object of profiles or efforts (low, medium, high, advanced) → profile → route',
    )
    .optional(),
  LLM_CA_BUNDLE: z.string().min(1).optional(),
  LLM_TOKEN_PARAM: z.enum(['max_tokens', 'max_completion_tokens']).optional(),
  LLM_BUDGET_USD: z.literal('10', 'must be exactly 10').optional(),
  LLM_CHECK_TIMEOUT_SEC: int(2, 30).default(10),
  LLM_DISCOVERY_RETRY_SEC: int(10, 600).default(60),
};
const llmSchema = z.object({ APP_ENV: appEnv, ...llmShape });

const schema = z.object({
  APP_ENV: appEnv,
  ROLE: z.enum(['all', 'api', 'worker']).default('all'),
  PORT: int(1, 65535).default(3000),
  // Listen address. Default: localhost on local, all interfaces elsewhere; Compose sets 0.0.0.0.
  HOST: z.string().min(1).optional(),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\/./, 'must be a postgres:// URL'),
  APP_ACCESS_CODE: z.string().min(8).max(128),
  JUDGE_ACCESS_CODE: z.string().min(8).max(128).optional(),
  SESSION_SECRET: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, 'must be 32 bytes, base64'),
  HOST_ID: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,39}$/, 'must be a slug')
    .optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  ...llmShape,
  REVIEW_AUTORUN: z.enum(['true', 'false']).default('true'),
  SHUTDOWN_GRACE_MS: int(1000, 30_000).default(10_000),
  COMPUTE_THREADS: int(2, 64).optional(),
  RATE_LIMIT_LOGIN_FAILURES: int(1, 50).default(5),
  RATE_LIMIT_AI_JOBS: int(1, 30).default(10),
  RATE_LIMIT_API_PER_MIN: int(60, 1200).default(300),
  // Module 08 §1.5: the job runner, tracing and prompt retention.
  JOBS_LLM_CONCURRENCY: int(1, 8).default(2),
  JOBS_ALT_CONCURRENCY: int(1, 16).default(4),
  JOBS_DISPATCH_INTERVAL_MS: int(500, 10_000).default(2000),
  JOBS_SWEEP_INTERVAL_MS: int(2000, 60_000).default(10_000),
  JOBS_REDISPATCH_AFTER_SEC: int(10, 300).default(60),
  JOBS_LEASE_RENEW_SEC: int(5, 30).default(20),
  JOBS_DEADLINE_MARGIN_SEC: int(1, 15).default(5),
  TRACE_FLUSH_MS: int(100, 5000).default(1000),
  TRACE_FLUSH_MAX_SPANS: int(10, 1000).default(100),
  PROMPT_RETENTION_DAYS: int(1, 30).default(7),
  // D-50 (module 09 KEY-02): workspace AI provider keys. All optional: the key-encryption key defaults to one
  // derived from SESSION_SECRET; the Crest gateway is offered only where its origin is configured.
  PROVIDER_KEYS_KEK: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, 'must be 32 bytes, base64')
    .optional(),
  PROVIDER_KEYS_KEK_ID: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, 'must be a short slug')
    .optional(),
  CREST_GATEWAY_URL: z
    .url({ protocol: /^https$/ })
    .refine((value) => new URL(value).pathname === '/' && !value.endsWith('/'), {
      message: 'must be an HTTPS origin with no path, trailing slash or /v1',
    })
    .optional(),
  PROVIDER_CA_BUNDLE: z.string().min(1).optional(),
  BUILD_SHA: z.string().default('dev'),
  BUILD_TIME: z.iso.datetime().optional(),
  TRUST_PROXY: z.enum(['true', 'false']).optional(),
});

type Raw = z.infer<typeof schema>;
type LlmRaw = z.infer<typeof llmSchema>;

export interface LlmEnv {
  transport: LlmRaw['LLM_TRANSPORT'];
  preset: PresetName;
  /** The preset's origin unless LLM_BASE_URL is set; undefined for crest without LLM_BASE_URL. */
  baseUrl: string | undefined;
  apiKey: string | undefined;
  apiKeyDemo: string | undefined;
  efforts: EffortRoutes;
  caBundle: string[];
  tokenParam: TokenParam;
  budgetUsd: 10 | undefined;
  checkTimeoutMs: number;
  discoveryRetryMs: number;
}

export interface Env {
  appEnv: Raw['APP_ENV'];
  role: Raw['ROLE'];
  port: number;
  /** Locally only this machine can connect; in a container the port must be reachable. */
  host: string;
  databaseUrl: string;
  accessCode: string;
  judgeAccessCode: string | undefined;
  sessionKey: Buffer;
  hostId: string;
  logLevel: (typeof LOG_LEVELS)[number];
  llm: LlmEnv;
  reviewAutoRun: boolean;
  shutdownGraceMs: number;
  computeThreads: number;
  rateLimits: { loginFailures: number; aiJobs: number; apiPerMin: number };
  /** Module 08 §1.5. */
  jobs: {
    llmConcurrency: number;
    altConcurrency: number;
    dispatchIntervalMs: number;
    sweepIntervalMs: number;
    redispatchAfterSec: number;
    leaseRenewSec: number;
    deadlineMarginSec: number;
    traceFlushMs: number;
    traceFlushMaxSpans: number;
    promptRetentionDays: number;
  };
  /**
   * The variables that set a setting's environment default (module 07 §2.2), exactly as given: absent
   * when unset, so the resolver can tell an operator's value from the code default.
   */
  settingDefaults: Readonly<Record<string, string | undefined>>;
  build: { sha: string; builtAt: string };
  /**
   * Behind Caddy (the Compose preview and T1) the client IP comes from X-Forwarded-For. A host with no
   * proxy in front (the native VM, D-45) sets TRUST_PROXY=false so the header cannot be spoofed.
   */
  trustProxy: boolean;
  /** D-50: workspace AI provider keys (module 09 KEY-02/KEY-03). */
  providerKeys: ProviderKeysEnv;
}

export interface ProviderKeysEnv {
  /** The 32-byte key-encryption key that seals every workspace key (AES-256-GCM). */
  kek: Buffer;
  /** Recorded on every sealed row, so a key sealed under another KEK is recognised, never misread. */
  kekId: string;
  /**
   * Every KEK that may open a stored row, by ID: the active one, and always the one derived from
   * SESSION_SECRET (`session-v1`), so adding PROVIDER_KEYS_KEK later never makes saved keys unreadable.
   */
  keks: Readonly<Record<string, Buffer>>;
  /** The Crest gateway's origin; undefined where this deployment does not offer Crest. */
  crestBaseUrl: string | undefined;
  /** Extra CA certificates for workspace provider connections (the gateway's CA, a TLS-inspecting proxy). */
  caFiles: string[];
}

export interface ConfigProblem {
  rule: string;
  variable: string;
  message: string;
}

export class ConfigError extends Error {
  constructor(readonly problems: ConfigProblem[]) {
    super(problems.map((p) => `[${p.rule}] ${p.variable}: ${p.message}`).join('\n'));
    this.name = 'ConfigError';
  }
}

const has = (source: NodeJS.ProcessEnv, name: string) => Boolean(source[name]);

type Refuse = (rule: string, variable: string, message: string) => void;

/** The startup rules table of Platform §2.5, applied after the per-variable checks pass. */
function startupRules(source: NodeJS.ProcessEnv, raw: Raw): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  const refuse: Refuse = (rule, variable, message) => problems.push({ rule, variable, message });
  const env = raw.APP_ENV;

  if (raw.ROLE !== 'all') {
    refuse('role-core', 'ROLE', 'only "all" exists in the core release (api/worker: OPS-01)');
  }
  if (env !== 'crest' && raw.JUDGE_ACCESS_CODE) {
    refuse('judge-code-crest-only', 'JUDGE_ACCESS_CODE', 'must be absent outside crest');
  }
  if (env === 'crest' && !raw.JUDGE_ACCESS_CODE) {
    refuse('judge-code-required', 'JUDGE_ACCESS_CODE', 'is required on crest');
  }
  if (env !== 'local') {
    for (const name of ['APP_ACCESS_CODE', 'JUDGE_ACCESS_CODE'] as const) {
      if (raw[name] && raw[name].length < 20) {
        refuse('access-code-length', name, 'must be at least 20 characters on preview and crest');
      }
    }
  }

  llmRules(source, raw, refuse);
  if (raw.PROVIDER_KEYS_KEK_ID && !raw.PROVIDER_KEYS_KEK) {
    refuse('kek-id-needs-kek', 'PROVIDER_KEYS_KEK_ID', 'is set without PROVIDER_KEYS_KEK');
  }
  if (raw.PROVIDER_KEYS_KEK_ID === 'session-v1') {
    refuse('kek-id-reserved', 'PROVIDER_KEYS_KEK_ID', 'session-v1 is reserved for the derived key');
  }
  try {
    readCaBundle(caFiles(raw.PROVIDER_CA_BUNDLE));
  } catch (error) {
    if (!(error instanceof CaBundleError)) throw error;
    refuse(
      'ca-bundle-readable',
      'PROVIDER_CA_BUNDLE',
      error.message.replace(/^LLM_CA_BUNDLE /, ''),
    );
  }
  return problems;
}

/** Module 09 §2.3 provider rules; also used by the `llm` command, which needs no database. */
function llmRules(source: NodeJS.ProcessEnv, raw: LlmRaw, refuse: Refuse): void {
  const env = raw.APP_ENV;
  const direct = raw.LLM_TRANSPORT === 'direct';

  for (const name of RETIRED) {
    if (has(source, name)) refuse('retired-variable', name, 'replaced by LLM_PRESET and LLM_*');
  }
  if (source.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    refuse('tls-verification-on', 'NODE_TLS_REJECT_UNAUTHORIZED', 'never disable TLS checks');
  }
  if (env === 'preview') {
    if (direct) refuse('preview-fixture-only', 'LLM_TRANSPORT', 'preview uses fixture only');
    for (const name of AI_PROVIDER_VARS) {
      if (has(source, name)) refuse('preview-no-provider', name, 'must be absent on preview');
    }
  }
  if (env === 'crest' && !direct) {
    refuse('crest-direct-only', 'LLM_TRANSPORT', 'crest uses direct only');
  }
  if (direct) {
    const required = ['LLM_API_KEY'];
    // A preset without a public origin (crest) needs LLM_BASE_URL; routes default to the preset's.
    if (!presetDefaults(raw.LLM_PRESET).baseUrl) required.push('LLM_BASE_URL');
    if (env === 'crest') required.push('LLM_CA_BUNDLE', 'LLM_BUDGET_USD');
    for (const name of required) {
      if (!has(source, name)) refuse('direct-requires', name, `is required with direct on ${env}`);
    }
    if (env === 'local' && raw.LLM_API_KEY_DEMO) {
      refuse('demo-key-crest-only', 'LLM_API_KEY_DEMO', 'must be absent on local');
    }
    if (env === 'local' && caFiles(raw.LLM_CA_BUNDLE).includes(GATEWAY_CA_MOUNT)) {
      refuse('no-crest-key-locally', 'LLM_CA_BUNDLE', 'the Crest gateway is used from T1 only');
    }
  } else if (env === 'local') {
    for (const name of AI_PROVIDER_VARS) {
      if (has(source, name)) refuse('fixture-no-provider', name, 'must be absent with fixture');
    }
  }
  try {
    readCaBundle(caFiles(raw.LLM_CA_BUNDLE));
  } catch (error) {
    if (!(error instanceof CaBundleError)) throw error;
    refuse('ca-bundle-readable', 'LLM_CA_BUNDLE', error.message.replace(/^LLM_CA_BUNDLE /, ''));
  }
}

// pnpm runs the server and the llm command inside backend/, so a relative path (for example
// .toolchain/certs/extra-ca.pem) is read from the workspace root, as written in .env.
function workspaceRoot(): string {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dirname(dir) === dir) return process.cwd();
  }
}

const caFiles = (value: string | undefined): string[] =>
  value
    ? value
        .split(',')
        .map((path) => path.trim())
        .filter(Boolean)
        .map((path) => (isAbsolute(path) ? path : resolve(workspaceRoot(), path)))
    : [];

function parse<S extends z.ZodType>(target: S, input: NodeJS.ProcessEnv) {
  // An empty value in an env file means "not set".
  const source = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== ''));
  if (source.APP_ENV === 'spike') {
    throw new ConfigError([
      { rule: 'spike-refused', variable: 'APP_ENV', message: 'spike is the probe, not the server' },
    ]);
  }
  const parsed = target.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => ({
        rule: 'invalid-value',
        variable: String(issue.path[0] ?? 'environment'),
        // Zod messages describe the rule (type, range, format); they never echo the value.
        message: issue.message.endsWith('received undefined') ? 'is required' : issue.message,
      })),
    );
  }
  return { source, raw: parsed.data as z.infer<S> };
}

function llmEnv(raw: LlmRaw): LlmEnv {
  const defaults = presetDefaults(raw.LLM_PRESET, {
    baseUrl: raw.LLM_BASE_URL,
    tokenParam: raw.LLM_TOKEN_PARAM,
    routes: raw.LLM_MODEL_ROUTES ? (parseRoutesOverride(raw.LLM_MODEL_ROUTES) ?? {}) : {},
  });
  return {
    transport: raw.LLM_TRANSPORT,
    preset: raw.LLM_PRESET,
    baseUrl: defaults.baseUrl ?? undefined,
    apiKey: raw.LLM_API_KEY,
    apiKeyDemo: raw.LLM_API_KEY_DEMO,
    efforts: defaults.efforts,
    caBundle: caFiles(raw.LLM_CA_BUNDLE),
    tokenParam: defaults.tokenParam,
    budgetUsd: raw.LLM_BUDGET_USD ? 10 : undefined,
    checkTimeoutMs: raw.LLM_CHECK_TIMEOUT_SEC * 1000,
    discoveryRetryMs: raw.LLM_DISCOVERY_RETRY_SEC * 1000,
  };
}

/** The provider configuration for a direct transport; null with fixture. */
export function providerConfig(llm: LlmEnv): ProviderConfig | null {
  if (llm.transport !== 'direct' || !llm.baseUrl || !llm.apiKey) return null;
  return {
    preset: llm.preset,
    baseUrl: llm.baseUrl,
    apiKey: llm.apiKey,
    tokenParam: llm.tokenParam,
    efforts: llm.efforts,
    caFiles: llm.caBundle,
    checkTimeoutMs: llm.checkTimeoutMs,
    requestTimeoutMs: 60_000,
  };
}

/** Only APP_ENV and the LLM_* variables, with the provider rules: for the `llm` command. */
export function readLlmEnv(input: NodeJS.ProcessEnv = process.env): {
  appEnv: LlmRaw['APP_ENV'];
  llm: LlmEnv;
} {
  const { source, raw } = parse(llmSchema, input);
  const problems: ConfigProblem[] = [];
  llmRules(source, raw, (rule, variable, message) => problems.push({ rule, variable, message }));
  if (problems.length) throw new ConfigError(problems);
  return { appEnv: raw.APP_ENV, llm: llmEnv(raw) };
}

/** Parses and checks the environment; throws ConfigError listing every problem at once. */
export function readEnv(input: NodeJS.ProcessEnv = process.env): Env {
  const { source, raw } = parse(schema, input);
  const problems = startupRules(source, raw);
  if (problems.length) throw new ConfigError(problems);

  return {
    appEnv: raw.APP_ENV,
    role: raw.ROLE,
    port: raw.PORT,
    host: raw.HOST ?? (raw.APP_ENV === 'local' ? 'localhost' : '0.0.0.0'),
    databaseUrl: raw.DATABASE_URL,
    accessCode: raw.APP_ACCESS_CODE,
    judgeAccessCode: raw.JUDGE_ACCESS_CODE,
    sessionKey: Buffer.from(raw.SESSION_SECRET, 'base64'),
    hostId:
      raw.HOST_ID ??
      (hostname()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-') ||
        'host'),
    logLevel: raw.LOG_LEVEL ?? (raw.APP_ENV === 'local' ? 'debug' : 'info'),
    llm: llmEnv(raw),
    reviewAutoRun: raw.REVIEW_AUTORUN === 'true',
    shutdownGraceMs: raw.SHUTDOWN_GRACE_MS,
    computeThreads: raw.COMPUTE_THREADS ?? Math.max(2, availableParallelism() - 1),
    rateLimits: {
      loginFailures: raw.RATE_LIMIT_LOGIN_FAILURES,
      aiJobs: raw.RATE_LIMIT_AI_JOBS,
      apiPerMin: raw.RATE_LIMIT_API_PER_MIN,
    },
    jobs: {
      llmConcurrency: raw.JOBS_LLM_CONCURRENCY,
      altConcurrency: raw.JOBS_ALT_CONCURRENCY,
      dispatchIntervalMs: raw.JOBS_DISPATCH_INTERVAL_MS,
      sweepIntervalMs: raw.JOBS_SWEEP_INTERVAL_MS,
      redispatchAfterSec: raw.JOBS_REDISPATCH_AFTER_SEC,
      leaseRenewSec: raw.JOBS_LEASE_RENEW_SEC,
      deadlineMarginSec: raw.JOBS_DEADLINE_MARGIN_SEC,
      traceFlushMs: raw.TRACE_FLUSH_MS,
      traceFlushMaxSpans: raw.TRACE_FLUSH_MAX_SPANS,
      promptRetentionDays: raw.PROMPT_RETENTION_DAYS,
    },
    settingDefaults: {
      RATE_LIMIT_API_PER_MIN: source.RATE_LIMIT_API_PER_MIN,
      RATE_LIMIT_AI_JOBS: source.RATE_LIMIT_AI_JOBS,
      LLM_MODEL_ROUTES: source.LLM_MODEL_ROUTES,
    },
    build: { sha: raw.BUILD_SHA, builtAt: raw.BUILD_TIME ?? new Date().toISOString() },
    trustProxy: raw.TRUST_PROXY ? raw.TRUST_PROXY === 'true' : raw.APP_ENV !== 'local',
    providerKeys: providerKeysEnv(raw),
  };
}

/**
 * D-50: new keys are sealed under PROVIDER_KEYS_KEK, or without it under a KEK derived from SESSION_SECRET
 * (HKDF-SHA256), so an installation needs no extra secret. Rows sealed under the derived KEK keep opening after
 * PROVIDER_KEYS_KEK is added (the VM's deploy adds one); rotating SESSION_SECRET makes those rows unreadable.
 */
function providerKeysEnv(raw: Raw): ProviderKeysEnv {
  const derived = Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(raw.SESSION_SECRET, 'base64'),
      'systemcraft',
      'provider-keys/v1',
      32,
    ),
  );
  const configured = raw.PROVIDER_KEYS_KEK ? Buffer.from(raw.PROVIDER_KEYS_KEK, 'base64') : null;
  const kek = configured ?? derived;
  const kekId = configured ? (raw.PROVIDER_KEYS_KEK_ID ?? 'env-1') : 'session-v1';
  const crestFromPlatform =
    raw.LLM_PRESET === 'crest' && raw.LLM_BASE_URL ? raw.LLM_BASE_URL : undefined;
  return {
    kek,
    kekId,
    keks: { 'session-v1': derived, [kekId]: kek },
    crestBaseUrl: raw.CREST_GATEWAY_URL ?? crestFromPlatform,
    caFiles: caFiles(raw.PROVIDER_CA_BUNDLE ?? raw.LLM_CA_BUNDLE),
  };
}
