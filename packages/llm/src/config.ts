import { parseModelRoutes, type ModelRoutes } from './routes.js';

// DEV-3 E3-D1-02 startup validation, consistent with apps/server/src/config/env.ts (DEV-4 §3.8): `direct` only on
// spike (the probe) and crest (T1) with every gateway variable; `fixture` is the only transport on local and preview,
// where any gateway variable is an error. Values are never printed.

const GATEWAY_VARIABLES = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_API_KEY_DEMO',
  'MODEL_ROUTES',
  'NODE_EXTRA_CA_CERTS',
] as const;
const REQUIRED_FOR_DIRECT = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'MODEL_ROUTES',
  'LLM_BUDGET_USD',
] as const;
/** A§10.2: the team shares one $10 budget (BudgetSummary.limitMicroUsd). */
const LLM_BUDGET_USD = 10;

export type LlmConfig =
  | { transport: 'fixture'; appEnv: 'local' | 'preview' }
  | {
      transport: 'direct';
      appEnv: 'spike' | 'crest';
      baseUrl: string;
      apiKey: string;
      /** Only when a separate capped demo key was issued; demo-tagged calls use it. */
      apiKeyDemo: string | null;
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

export function loadLlmConfig(env: Env): LlmConfig {
  const appEnv = env['APP_ENV'];
  const transport = env['LLM_TRANSPORT'];
  const violations: string[] = [];

  if (present(env['LLM_BUDGET_USD']) && Number(env['LLM_BUDGET_USD']) !== LLM_BUDGET_USD) {
    violations.push(`LLM_BUDGET_USD must be exactly ${LLM_BUDGET_USD}`);
  }

  if (appEnv === 'local' || appEnv === 'preview') {
    if (transport !== 'fixture') {
      violations.push(`LLM_TRANSPORT must be fixture when APP_ENV=${appEnv}`);
    }
    for (const name of GATEWAY_VARIABLES) {
      if (env[name] !== undefined) violations.push(`${name} must be absent when APP_ENV=${appEnv}`);
    }
    if (violations.length > 0) throw new LlmConfigError(violations);
    return { transport: 'fixture', appEnv };
  }

  if (appEnv !== 'spike' && appEnv !== 'crest') {
    throw new LlmConfigError(['APP_ENV must be one of local, preview, crest, spike']);
  }
  if (transport !== 'direct') {
    violations.push(`LLM_TRANSPORT must be direct when APP_ENV=${appEnv}`);
  }
  for (const name of REQUIRED_FOR_DIRECT) {
    if (!present(env[name])) violations.push(`${name} is required when APP_ENV=${appEnv}`);
  }
  const baseUrl = env['LLM_BASE_URL'];
  if (present(baseUrl) && !isGatewayOrigin(baseUrl)) {
    violations.push('LLM_BASE_URL must be an HTTPS origin with no path, trailing slash or /v1');
  }
  let routes: ModelRoutes = {};
  const routesJson = env['MODEL_ROUTES'];
  if (present(routesJson)) {
    const parsed = parseModelRoutes(routesJson);
    if (parsed.ok) routes = parsed.routes;
    else violations.push(parsed.error);
  }
  const apiKey = env['LLM_API_KEY'];
  if (violations.length > 0 || !present(baseUrl) || !present(apiKey)) {
    throw new LlmConfigError(violations);
  }
  const apiKeyDemo = env['LLM_API_KEY_DEMO'];
  return {
    transport: 'direct',
    appEnv,
    baseUrl,
    apiKey,
    apiKeyDemo: present(apiKeyDemo) ? apiKeyDemo : null,
    routes,
    budgetUsd: LLM_BUDGET_USD,
  };
}
