import { parseModelRoutes, type ModelRoutes } from './routes.js';

// DEV-3 E3-D1-02 startup validation, consistent with apps/server/src/config/env.ts (DEV-4 §3.8). LLM_TRANSPORT says
// whether live calls happen at all (`fixture` never calls a model); LLM_PROVIDER says where they go, and is the one
// switch between the two live targets:
// - `crest`, the organisers' gateway with the team key: only on approved Crest hosts, APP_ENV=spike (the probe) and
//   crest (T1), with every gateway variable. It is the default, so existing T1 and probe environments are unchanged.
// - `openai`, the public OpenAI API with a developer's own OPENAI_API_KEY: only on APP_ENV=local, for testing the code
//   before gateway access. The team key never leaves an approved host, and preview never makes a live call.
// Values are never printed.

const GATEWAY_VARIABLES = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_API_KEY_DEMO',
  'MODEL_ROUTES',
  'NODE_EXTRA_CA_CERTS',
] as const;
const OPENAI_VARIABLES = ['OPENAI_API_KEY', 'OPENAI_MODEL_ROUTES'] as const;
const REQUIRED_FOR_CREST = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'MODEL_ROUTES',
  'LLM_BUDGET_USD',
] as const;
const REQUIRED_FOR_OPENAI = ['OPENAI_API_KEY', 'OPENAI_MODEL_ROUTES'] as const;
/** A§10.2: the team shares one $10 budget (BudgetSummary.limitMicroUsd). */
const LLM_BUDGET_USD = 10;

/** The public OpenAI API origin (no /v1: the transport adds it once, as for the gateway). */
export const OPENAI_ORIGIN = 'https://api.openai.com';

export type LlmProvider = 'crest' | 'openai';

export type LlmConfig =
  | { transport: 'fixture'; appEnv: 'local' | 'preview' }
  | {
      transport: 'direct';
      provider: 'crest';
      appEnv: 'spike' | 'crest';
      baseUrl: string;
      apiKey: string;
      /** Only when a separate capped demo key was issued; demo-tagged calls use it. */
      apiKeyDemo: string | null;
      routes: ModelRoutes;
      budgetUsd: typeof LLM_BUDGET_USD;
    }
  | {
      transport: 'direct';
      provider: 'openai';
      appEnv: 'local';
      baseUrl: typeof OPENAI_ORIGIN;
      apiKey: string;
      apiKeyDemo: null;
      /** OPENAI_MODEL_ROUTES: OpenAI model IDs per task, kept apart from the gateway's MODEL_ROUTES. */
      routes: ModelRoutes;
      budgetUsd: typeof LLM_BUDGET_USD;
    };

export class LlmConfigError extends Error {
  override readonly name = 'LlmConfigError';
  constructor(readonly violations: readonly string[]) {
    super(`LLM configuration rejected:\n${violations.map((rule) => `  - ${rule}`).join('\n')}`);
  }
}

type Env = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined): value is string => value !== undefined && value !== '';

/** The approved HTTPS origin, without a path, trailing slash or /v1 (docs/hackathon2_api_sop.md). */
export function isGatewayOrigin(value: string): boolean {
  const url = URL.parse(value);
  return (
    url !== null &&
    url.protocol === 'https:' &&
    !value.endsWith('/') &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === ''
  );
}

function routesFrom(env: Env, name: 'MODEL_ROUTES' | 'OPENAI_MODEL_ROUTES', violations: string[]) {
  const json = env[name];
  if (!present(json)) return {};
  const parsed = parseModelRoutes(json);
  if (parsed.ok) return parsed.routes;
  violations.push(parsed.error.replace('MODEL_ROUTES', name));
  return {};
}

function absent(env: Env, names: readonly string[], appEnv: string, violations: string[]): void {
  for (const name of names) {
    if (env[name] !== undefined) violations.push(`${name} must be absent when APP_ENV=${appEnv}`);
  }
}

function localConfig(env: Env, violations: string[]): LlmConfig {
  const transport = env['LLM_TRANSPORT'];
  const provider = env['LLM_PROVIDER'];
  absent(env, GATEWAY_VARIABLES, 'local', violations);
  if (provider === 'crest') {
    violations.push(
      'LLM_PROVIDER=crest needs an approved Crest host: APP_ENV=spike for the probe or crest for T1',
    );
  }
  if (transport === 'fixture') {
    if (violations.length > 0) throw new LlmConfigError(violations);
    return { transport: 'fixture', appEnv: 'local' };
  }
  if (transport !== 'direct') {
    violations.push('LLM_TRANSPORT must be fixture or direct when APP_ENV=local');
  } else if (provider !== 'openai') {
    violations.push(
      'LLM_TRANSPORT=direct on APP_ENV=local needs LLM_PROVIDER=openai and your own OPENAI_API_KEY',
    );
  }
  for (const name of REQUIRED_FOR_OPENAI) {
    if (!present(env[name])) violations.push(`${name} is required when LLM_PROVIDER=openai`);
  }
  const routes = routesFrom(env, 'OPENAI_MODEL_ROUTES', violations);
  const apiKey = env['OPENAI_API_KEY'];
  if (violations.length > 0 || !present(apiKey)) throw new LlmConfigError(violations);
  return {
    transport: 'direct',
    provider: 'openai',
    appEnv: 'local',
    baseUrl: OPENAI_ORIGIN,
    apiKey,
    apiKeyDemo: null,
    routes,
    budgetUsd: LLM_BUDGET_USD,
  };
}

export function loadLlmConfig(env: Env): LlmConfig {
  const appEnv = env['APP_ENV'];
  const transport = env['LLM_TRANSPORT'];
  const provider = env['LLM_PROVIDER'];
  const violations: string[] = [];

  if (present(env['LLM_BUDGET_USD']) && Number(env['LLM_BUDGET_USD']) !== LLM_BUDGET_USD) {
    violations.push(`LLM_BUDGET_USD must be exactly ${LLM_BUDGET_USD}`);
  }
  if (provider !== undefined && provider !== 'crest' && provider !== 'openai') {
    violations.push('LLM_PROVIDER must be crest or openai');
  }

  if (appEnv === 'local') return localConfig(env, violations);

  if (appEnv === 'preview') {
    if (transport !== 'fixture') {
      violations.push('LLM_TRANSPORT must be fixture when APP_ENV=preview');
    }
    absent(env, [...GATEWAY_VARIABLES, ...OPENAI_VARIABLES, 'LLM_PROVIDER'], 'preview', violations);
    if (violations.length > 0) throw new LlmConfigError(violations);
    return { transport: 'fixture', appEnv: 'preview' };
  }

  if (appEnv !== 'spike' && appEnv !== 'crest') {
    throw new LlmConfigError(['APP_ENV must be one of local, preview, crest, spike']);
  }
  if (transport !== 'direct') {
    violations.push(`LLM_TRANSPORT must be direct when APP_ENV=${appEnv}`);
  }
  if (provider === 'openai') {
    violations.push(`LLM_PROVIDER=openai is for local testing; APP_ENV=${appEnv} uses the gateway`);
  }
  absent(env, OPENAI_VARIABLES, appEnv, violations);
  for (const name of REQUIRED_FOR_CREST) {
    if (!present(env[name])) violations.push(`${name} is required when APP_ENV=${appEnv}`);
  }
  const baseUrl = env['LLM_BASE_URL'];
  if (present(baseUrl) && !isGatewayOrigin(baseUrl)) {
    violations.push('LLM_BASE_URL must be an HTTPS origin with no path, trailing slash or /v1');
  }
  const routes = routesFrom(env, 'MODEL_ROUTES', violations);
  const apiKey = env['LLM_API_KEY'];
  if (violations.length > 0 || !present(baseUrl) || !present(apiKey)) {
    throw new LlmConfigError(violations);
  }
  const apiKeyDemo = env['LLM_API_KEY_DEMO'];
  return {
    transport: 'direct',
    provider: 'crest',
    appEnv,
    baseUrl,
    apiKey,
    apiKeyDemo: present(apiKeyDemo) ? apiKeyDemo : null,
    routes,
    budgetUsd: LLM_BUDGET_USD,
  };
}
