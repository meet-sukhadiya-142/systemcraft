import type { ErrorCode } from '@systemcraft/domain';
import type { Budget } from './budget.js';
import { classifyFailure, type Failure } from './check.js';
import type { ProviderConfig } from './provider.js';
import { costMicroUsd, RATES, type RatesCard, usdToMicro } from './rates.js';
import { OUTPUT_CAPS, type Routes, TASK_PROFILE, type Task } from './routes.js';
import { INPUT_TOKEN_LIMIT, inputTokenBound } from './tokens.js';
import {
  type ChatMessage,
  createDirectTransport,
  type DirectTransport,
} from './transports/direct.js';

// One paid attempt: route by task → input guard → rate → reservation → transport → settlement.
// Retries, fallback on retry, tracing, the cache and schema parsing are later slices of module 09.

type Code<C extends ErrorCode> = C;
export type BlockedCode = Code<
  'E_ROUTE_UNAVAILABLE' | 'E_CONTEXT_LIMIT' | 'E_RATES_UNCONFIRMED' | 'E_BUDGET_BLOCKED'
>;
export type CostSource = 'proxy' | 'usage_rates' | 'unknown';

export interface Attempt {
  model: string;
  reservationMicroUsd: number;
  latencyMs: number;
}

export type LlmResult =
  | (Attempt & {
      status: 'ok' | 'refused' | 'incomplete';
      code: Code<'E_REFUSED' | 'E_INCOMPLETE_RESPONSE'> | null;
      text: string | null;
      finishReason: string | null;
      servedModel: string | null;
      usage: { inputTokens: number; outputTokens: number } | null;
      costMicroUsd: number;
      costSource: CostSource;
    })
  | { status: 'blocked'; code: BlockedCode; model: string | null }
  | (Attempt & { status: 'error'; code: Code<'E_GATEWAY_UNAVAILABLE'>; failure: Failure });

export interface CompleteRequest {
  task: Task;
  messages: ChatMessage[];
  /** Lower than the task's cap only; the task cap is the bound. */
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface LlmClient {
  complete(request: CompleteRequest): Promise<LlmResult>;
}

export function createLlmClient(options: {
  provider: ProviderConfig;
  budget: Budget;
  /** Discovery's effective routes; defaults to the configured ones. */
  routes?: () => Routes;
  rates?: RatesCard;
  transport?: DirectTransport;
}): LlmClient {
  const { provider, budget } = options;
  const rates = options.rates ?? RATES;
  const transport = options.transport ?? createDirectTransport(provider);
  const routes = options.routes ?? (() => provider.routes);

  return {
    async complete(request) {
      const route = routes()[TASK_PROFILE[request.task]];
      const model = route.primary;
      if (model === null) return { status: 'blocked', code: 'E_ROUTE_UNAVAILABLE', model };

      const cap = OUTPUT_CAPS[request.task];
      const chat = {
        model,
        messages: request.messages,
        maxOutputTokens: Math.min(request.maxOutputTokens ?? cap, cap),
        reasoningEffort: route.reasoningEffort,
      };
      const inputBound = inputTokenBound(transport.body(chat));
      if (inputBound > INPUT_TOKEN_LIMIT)
        return { status: 'blocked', code: 'E_CONTEXT_LIMIT', model };

      const rate = rates[model];
      if (!rate) return { status: 'blocked', code: 'E_RATES_UNCONFIRMED', model };
      const reservationMicroUsd = costMicroUsd(rate, inputBound, chat.maxOutputTokens);
      const reservation = budget.reserve(reservationMicroUsd);
      if (reservation === null) return { status: 'blocked', code: 'E_BUDGET_BLOCKED', model };

      const started = performance.now();
      const latency = () => Math.round(performance.now() - started);
      let response;
      try {
        response = await transport.chat(chat, {
          timeoutMs: request.timeoutMs ?? provider.requestTimeoutMs,
          signal: request.signal,
        });
      } catch (error) {
        // The request may have reached the provider, so the reservation stays committed.
        budget.settle(reservation, null);
        return {
          status: 'error',
          code: 'E_GATEWAY_UNAVAILABLE',
          failure: classifyFailure(error),
          model,
          reservationMicroUsd,
          latencyMs: latency(),
        };
      }

      const [costMicro, costSource]: [number, CostSource] =
        response.proxyCostUsd !== null
          ? [usdToMicro(response.proxyCostUsd), 'proxy']
          : response.usage
            ? [
                costMicroUsd(rate, response.usage.inputTokens, response.usage.outputTokens),
                'usage_rates',
              ]
            : [reservationMicroUsd, 'unknown'];
      budget.settle(reservation, costSource === 'unknown' ? null : costMicro);

      const refused = response.refusal !== null || response.finishReason === 'content_filter';
      const incomplete = !refused && response.finishReason === 'length';
      return {
        status: refused ? 'refused' : incomplete ? 'incomplete' : 'ok',
        code: refused ? 'E_REFUSED' : incomplete ? 'E_INCOMPLETE_RESPONSE' : null,
        text: response.text,
        finishReason: response.finishReason,
        servedModel: response.servedModel,
        usage: response.usage,
        costMicroUsd: costMicro,
        costSource,
        model,
        reservationMicroUsd,
        latencyMs: latency(),
      };
    },
  };
}
