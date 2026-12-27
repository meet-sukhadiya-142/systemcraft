import type { AiEffort } from '@systemcraft/domain';
import type { Failure } from './check.js';
import type { BoundSource } from './rates.js';
import type { OutputMode, Task } from './routes.js';
import type { ChatMessage } from './transports/direct.js';

// What the call chain (call.ts) needs from a transport: a plan (route, input guard, rate and bound gate) before
// anything is reserved, then the one attempt. Fixture attempts are free; live attempts go to the one configured
// endpoint through the official SDK.

export interface AttemptRequest {
  task: Task;
  /** The AI effort the job was admitted with; the transport may step it down, never up. */
  effort: AiEffort;
  messages: ChatMessage[];
  promptVersion: string;
  /** The second transport retry uses the task's fallback route when one is set. */
  route: 'primary' | 'fallback';
  /** 1 for the first call of this task in the job, 2 for the next: picks `<attempt>.json` of a fixture scenario. */
  callNo: number;
  /** The fixture scenario of the job (`fixture:<id>` tag); null when none matched. */
  scenarioId: string | null;
  /** The task's output schema as JSON Schema, built only for routes with strict structured output. */
  jsonSchema?: () => object;
  /** `llm:try` only: a lower output cap than the task's, and plain text instead of the route's JSON mode. */
  maxOutputTokens?: number;
  output?: OutputMode;
  /** The last answer was cut off: this attempt gets twice the output cap, up to `MAX_OUTPUT_TOKENS`. */
  moreRoom?: boolean;
}

export type PlanCode = 'E_ROUTE_UNAVAILABLE' | 'E_CONTEXT_LIMIT' | 'E_RATES_UNCONFIRMED';

export type Plan =
  | {
      ok: true;
      model: string;
      /** The effort actually routed, after any step-down (the requested effort for fixtures). */
      effort: AiEffort;
      /** The effective output cap of this attempt; null for fixtures. */
      maxOutputTokens: number | null;
      /** The routed reasoning effort, when the route asks for one. */
      reasoningEffort: string | null;
      /** Upper bound on this attempt's charge; 0 for fixtures. */
      reservationMicroUsd: number;
      bound: BoundSource | null;
      output: OutputMode | null;
    }
  | { ok: false; code: PlanCode; model: string | null };

export type AnswerStatus = 'ok' | 'refused' | 'incomplete' | 'invalid' | 'error' | 'blocked';

export interface TransportAnswer {
  status: AnswerStatus;
  code: string | null;
  /** The output to validate for `ok` (parsed JSON, or undefined when the text was not JSON). */
  value: unknown;
  servedModel: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  /** Null = unknown: the reservation keeps counting at its full amount. */
  costMicroUsd: number | null;
  costSource: 'proxy' | 'usage_rates' | null;
  latencyMs: number;
  /** Output tokens spent on thinking, when the provider reports them. They count towards the output cap. */
  reasoningTokens?: number | null;
  /** A `429`, `5xx` or transport failure that a client retry may fix; never a schema failure or a budget refusal. */
  retryable: boolean;
  retryAfterMs: number | null;
  /** Live only: the answer's text as received (`llm:try` prints it). */
  text?: string | null;
  /** Live only: why the transport failed, without the provider's message. */
  failure?: Failure;
}

export interface LlmTransport {
  origin: 'fixture' | 'live';
  plan(request: AttemptRequest): Plan;
  send(
    request: AttemptRequest,
    plan: Extract<Plan, { ok: true }>,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<TransportAnswer>;
}

export const answer = (
  status: AnswerStatus,
  code: string | null,
  extra: Partial<TransportAnswer> = {},
): TransportAnswer => ({
  status,
  code,
  value: undefined,
  servedModel: null,
  usage: null,
  costMicroUsd: null,
  costSource: null,
  latencyMs: 0,
  retryable: false,
  retryAfterMs: null,
  ...extra,
});
