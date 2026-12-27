import type { AiEffort, ErrorCode } from '@systemcraft/domain';
import type { Budget } from './budget.js';
import type { Failure } from './check.js';
import type { ProviderConfig } from './provider.js';
import type { RatesCard, SpendEnv } from './rates.js';
import type { EffortRoutes, Task } from './routes.js';
import type { AttemptRequest } from './transport.js';
import type { ChatMessage, DirectTransport } from './transports/direct.js';
import { liveTransport } from './transports/live.js';

// `pnpm llm:try`: one plain-text attempt through the same live transport as every job (route, input guard, rate and
// bound gate, reservation, call, settlement), under an in-memory budget. Jobs use `createCaller` (call.ts).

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
      servedModel: string | null;
      usage: { inputTokens: number; outputTokens: number } | null;
      costMicroUsd: number;
      costSource: CostSource;
    })
  | { status: 'blocked'; code: BlockedCode; model: string | null }
  | (Attempt & { status: 'error'; code: Code<'E_GATEWAY_UNAVAILABLE'>; failure: Failure });

export interface CompleteRequest {
  task: Task;
  /** The AI effort for this call (default `medium`). */
  effort?: AiEffort;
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
  appEnv: SpendEnv;
  /** Discovery's effective routes; defaults to the configured ones. */
  routes?: () => EffortRoutes;
  rates?: RatesCard;
  transport?: DirectTransport;
}): LlmClient {
  const { budget } = options;
  const live = liveTransport({
    provider: options.provider,
    appEnv: options.appEnv,
    ...(options.routes ? { routes: options.routes } : {}),
    ...(options.rates ? { rates: options.rates } : {}),
    ...(options.transport ? { direct: options.transport } : {}),
  });

  return {
    async complete(request) {
      const attempt: AttemptRequest = {
        task: request.task,
        effort: request.effort ?? 'medium',
        messages: request.messages,
        promptVersion: 'try@v1',
        route: 'primary',
        callNo: 1,
        scenarioId: null,
        output: 'text',
        ...(request.maxOutputTokens === undefined
          ? {}
          : { maxOutputTokens: request.maxOutputTokens }),
      };
      const plan = live.plan(attempt);
      if (!plan.ok) return { status: 'blocked', code: plan.code, model: plan.model };
      const { model, reservationMicroUsd } = plan;
      const reservation = budget.reserve(reservationMicroUsd);
      if (reservation === null) return { status: 'blocked', code: 'E_BUDGET_BLOCKED', model };

      const answer = await live.send(attempt, plan, {
        ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
        ...(request.signal ? { signal: request.signal } : {}),
      });
      if (answer.status === 'blocked') {
        budget.release(reservation);
        return { status: 'blocked', code: 'E_BUDGET_BLOCKED', model };
      }
      // An unknown cost (an error, or no usage and no cost header) keeps the full reservation.
      budget.settle(reservation, answer.costMicroUsd);
      if (answer.status === 'error' || answer.status === 'invalid') {
        return {
          status: 'error',
          code: 'E_GATEWAY_UNAVAILABLE',
          failure: answer.failure ?? { reason: 'http', status: null, code: null },
          model,
          reservationMicroUsd,
          latencyMs: answer.latencyMs,
        };
      }
      const known = answer.costMicroUsd !== null;
      return {
        status: answer.status,
        code:
          answer.status === 'ok' ? null : (answer.code as 'E_REFUSED' | 'E_INCOMPLETE_RESPONSE'),
        text: answer.text ?? null,
        servedModel: answer.servedModel,
        usage: answer.usage,
        costMicroUsd: known ? answer.costMicroUsd! : reservationMicroUsd,
        costSource: known ? (answer.costSource ?? 'unknown') : 'unknown',
        model,
        reservationMicroUsd,
        latencyMs: answer.latencyMs,
      };
    },
  };
}
