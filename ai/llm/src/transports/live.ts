import { classifyFailure, isBudgetRefusal, isRetryable, retryAfterMs } from '../check.js';
import type { ProviderConfig } from '../provider.js';
import {
  costMicroUsd,
  RATES_CARD,
  type RatesCard,
  rateOf,
  reservationFor,
  type SpendEnv,
  usdToMicro,
} from '../rates.js';
import {
  type EffortRoutes,
  MAX_OUTPUT_TOKENS,
  OUTPUT_CAPS,
  type OutputMode,
  routeFor,
  TASK_PROFILE,
} from '../routes.js';
import { INPUT_TOKEN_LIMIT } from '../tokens.js';
import { answer, type AttemptRequest, type LlmTransport, type Plan } from '../transport.js';
import {
  type ChatRequest,
  createDirectTransport,
  type DirectTransport,
  type ResponseFormat,
} from './direct.js';

// The live transport: the one configured endpoint (UR-1). `plan` routes the task, applies the input guard to the
// exact body that would be sent and computes the upper-bound reservation under an accepted bound source; `send`
// makes the attempt and settles it from the proxy's cost header, else reported usage × the rate, else `unknown`.

export interface LiveOptions {
  provider: ProviderConfig;
  /** Discovery's effective routes; defaults to the configured ones. */
  routes?: () => EffortRoutes;
  appEnv: SpendEnv;
  rates?: RatesCard;
  direct?: DirectTransport;
}

const parseJson = (text: string | null): unknown => {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export function liveTransport(options: LiveOptions): LlmTransport & {
  /** The exact request of an attempt, for the input guard and `llm:try`. */
  chatOf(request: AttemptRequest, model: string): ChatRequest;
  direct: DirectTransport;
} {
  const { provider, appEnv } = options;
  const rates = options.rates ?? RATES_CARD;
  const routes = options.routes ?? (() => provider.efforts);
  const direct = options.direct ?? createDirectTransport(provider);

  /** The profile's route at the request's effort, stepping down only; null when none routes it. */
  const resolvedOf = (request: AttemptRequest) =>
    routeFor(routes(), request.effort, TASK_PROFILE[request.task]);

  /** The task cap times the route's `outputCapFactor`; `request.maxOutputTokens` may only lower it. */
  const capOf = (request: AttemptRequest, route: { outputCapFactor?: number }) => {
    const cap = Math.round(OUTPUT_CAPS[request.task] * (route.outputCapFactor ?? 1));
    const room = request.moreRoom ? Math.max(cap, Math.min(cap * 2, MAX_OUTPUT_TOKENS)) : cap;
    return Math.min(request.maxOutputTokens ?? room, room);
  };

  const outputOf = (request: AttemptRequest, route: { output?: OutputMode }) =>
    request.output ?? route.output ?? 'json_object';

  function chatOf(request: AttemptRequest, model: string): ChatRequest {
    const resolved = resolvedOf(request);
    if (!resolved) throw new Error('unrouted');
    const { route } = resolved;
    const output = outputOf(request, route);
    const responseFormat: ResponseFormat | undefined =
      output === 'json_schema' && request.jsonSchema
        ? {
            type: 'json_schema',
            json_schema: { name: request.task, schema: request.jsonSchema(), strict: true },
          }
        : output === 'text'
          ? undefined
          : { type: 'json_object' };
    return {
      model,
      messages: request.messages,
      maxOutputTokens: capOf(request, route),
      ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
      ...(responseFormat ? { responseFormat } : {}),
    };
  }

  function plan(request: AttemptRequest): Plan {
    const resolved = resolvedOf(request);
    if (!resolved) return { ok: false, code: 'E_ROUTE_UNAVAILABLE', model: null };
    const { route, effort } = resolved;
    // The second transport retry uses the fallback of the same effective effort's route.
    const model = request.route === 'fallback' ? route.fallback : route.primary;
    if (model === null) return { ok: false, code: 'E_ROUTE_UNAVAILABLE', model: null };
    const chat = chatOf(request, model);
    const bytes = Buffer.byteLength(direct.body(chat), 'utf8');
    // The reservation counts the chat's cap, so a route's outputCapFactor is reserved too.
    const reservation = reservationFor(model, bytes, chat.maxOutputTokens, appEnv, rates);
    if (!reservation.ok) {
      // The guard still applies with the card's estimate allowance when no bound source exists.
      if (bytes + rates.estimateOverheadTokens > INPUT_TOKEN_LIMIT) {
        return { ok: false, code: 'E_CONTEXT_LIMIT', model };
      }
      return { ok: false, code: reservation.code, model };
    }
    // Input guard (ARCHITECTURE §10.2): the bound's billed-input ceiling for the exact body, framing included.
    if (bytes + reservation.overheadTokens > INPUT_TOKEN_LIMIT) {
      return { ok: false, code: 'E_CONTEXT_LIMIT', model };
    }
    return {
      ok: true,
      model,
      effort,
      maxOutputTokens: chat.maxOutputTokens,
      reasoningEffort: route.reasoningEffort ?? null,
      reservationMicroUsd: reservation.microUsd,
      bound: reservation.bound,
      output: outputOf(request, route),
    };
  }

  return {
    origin: 'live',
    direct,
    chatOf,
    plan,

    async send(request, planned, sendOptions = {}) {
      const started = performance.now();
      const latency = () => Math.round(performance.now() - started);
      const chat = chatOf(request, planned.model);
      let response;
      try {
        response = await direct.chat(chat, {
          timeoutMs: sendOptions.timeoutMs ?? provider.requestTimeoutMs,
          signal: sendOptions.signal,
        });
      } catch (error) {
        // The request may have reached the provider: the reservation keeps counting (unknown).
        const failure = classifyFailure(error);
        const budgetRefusal = isBudgetRefusal(error, failure);
        return answer(
          budgetRefusal ? 'blocked' : 'error',
          budgetRefusal ? 'E_BUDGET_BLOCKED' : 'E_GATEWAY_UNAVAILABLE',
          {
            latencyMs: latency(),
            retryable: !budgetRefusal && isRetryable(failure),
            retryAfterMs: retryAfterMs(error),
            failure,
            // A provider budget refusal charged nothing; any other failure may have been billed.
            costMicroUsd: budgetRefusal ? 0 : null,
          },
        );
      }
      const rate = rateOf(planned.model, rates);
      const [cost, costSource]: [number | null, 'proxy' | 'usage_rates' | null] =
        response.proxyCostUsd !== null
          ? [usdToMicro(response.proxyCostUsd), 'proxy']
          : response.usage && rate
            ? [
                costMicroUsd(rate, response.usage.inputTokens, response.usage.outputTokens),
                'usage_rates',
              ]
            : [null, null];
      const refused = response.refusal !== null || response.finishReason === 'content_filter';
      const incomplete = !refused && response.finishReason === 'length';
      const base = {
        servedModel: response.servedModel,
        usage: response.usage,
        costMicroUsd: cost,
        costSource,
        latencyMs: latency(),
        reasoningTokens: response.reasoningTokens,
        text: response.text,
      };
      if (refused) return answer('refused', 'E_REFUSED', base);
      if (incomplete) return answer('incomplete', 'E_INCOMPLETE_RESPONSE', base);
      return answer('ok', null, { ...base, value: parseJson(response.text) });
    },
  };
}
