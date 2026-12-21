import type { RatesCard } from '@systemcraft/domain';
import crestRates from '../config/rates.json' with { type: 'json' };
import openaiRates from '../config/rates.openai.json' with { type: 'json' };
import { loadRatesCard } from './budget.js';
import { DEFAULT_ATTEMPT_TIMEOUT_MS } from './client.js';
import type { LlmConfig } from './config.js';
import type { Transport } from './port.js';
import type { ModelRoutes } from './routes.js';
import { createDirectTransport, type CreateChatClient } from './transports/direct.js';

// Everything that differs between the two live targets is chosen here, from LLM_PROVIDER alone (config.ts), so the rest
// of the client, the pipelines and the callers never branch on the provider:
// - crest: the organisers' gateway, config/rates.json (organiser-confirmed rates, held until confirmed), MODEL_ROUTES;
// - openai: the public OpenAI API with a developer's own key, config/rates.openai.json (OpenAI's published prices),
//   OPENAI_MODEL_ROUTES, and max_completion_tokens, which current OpenAI models require.
// Both use JSON-only mode with local Zod validation: the task schemas have optional fields, which strict JSON Schema
// output (every property required) refuses. Temperature stays the provider default until route qualification
// (E3-PROBE-01) records which routes accept a low one.

export type DirectConfig = Extract<LlmConfig, { transport: 'direct' }>;

export type LiveSetup = {
  transport: Transport;
  routes: ModelRoutes;
  rates: RatesCard;
  /** A separate capped demo key exists, so demo-tagged calls use the demo key class. */
  demoKey: boolean;
};

export function ratesFor(provider: DirectConfig['provider']): RatesCard {
  return loadRatesCard(provider === 'openai' ? openaiRates : crestRates);
}

export function liveSetup(
  config: DirectConfig,
  options: { timeoutMs?: number; createClient?: CreateChatClient } = {},
): LiveSetup {
  const transport = createDirectTransport({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    apiKeyDemo: config.apiKeyDemo,
    timeoutMs: options.timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS,
    strictSchema: () => false,
    temperature: () => null,
    tokenLimitParam: config.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens',
    ...(options.createClient === undefined ? {} : { createClient: options.createClient }),
  });
  return {
    transport,
    routes: config.routes,
    rates: ratesFor(config.provider),
    demoKey: config.apiKeyDemo !== null,
  };
}
