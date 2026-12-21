import type { LLMMessage, TaskId } from '@systemcraft/domain';

// The LLMClient port itself (LLMClient, LLMRequest<T>, LLMResult<T>) and the ports E4 implements (BudgetLedgerPort,
// LlmSpanPort, PromptStorePort, LlmCachePort) are frozen in @systemcraft/domain (CONTRACTS §3.7, §8). This file adds
// only the transport seam inside packages/llm (DEV-3 §2).
export type {
  BudgetLedgerPort,
  LedgerReservation,
  LedgerSettlement,
  LLMClient,
  LLMMessage,
  LLMRequest,
  LLMResult,
  LlmCachePort,
  LlmSpanPort,
  PromptStorePort,
} from '@systemcraft/domain';

export type Usage = { inputTokens: number; outputTokens: number };

/** The LiteLLM proxy's response headers (DEV-3 §4); an omitted header is null, never 0. */
export type ProxyHeaders = {
  callId: string | null;
  /** x-litellm-response-cost, USD as sent by the proxy. */
  responseCostUsd: string | null;
  attemptedRetries: number | null;
  attemptedFallbacks: number | null;
  /** x-litellm-model-group: the name the client asked for, not the upstream model. */
  modelGroup: string | null;
  /** x-litellm-model-id */
  modelId: string | null;
  /** x-litellm-key-spend, USD; kept for reconciliation only. */
  keySpendUsd: string | null;
};

export const NO_PROXY_HEADERS: ProxyHeaders = {
  callId: null,
  responseCostUsd: null,
  attemptedRetries: null,
  attemptedFallbacks: null,
  modelGroup: null,
  modelId: null,
  keySpendUsd: null,
};

export type TransportRequest = {
  task: TaskId;
  model: string;
  messages: readonly LLMMessage[];
  /** The output schema's name (TASK_OUTPUT_SCHEMA) and its JSON Schema (z.toJSONSchema, GD-23). */
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  outputCap: number;
  promptVersion: string;
  tags: readonly string[];
  keyClass: 'main' | 'demo';
};

export type TransportOutcome =
  /** `content` is the raw answer: text for a live call, the fixture's JSON or text for a fixture. */
  | {
      kind: 'completion';
      content: unknown;
      finish: 'stop' | 'length';
      usage: Usage | null;
      proxy: ProxyHeaders;
    }
  | { kind: 'refusal'; usage: Usage | null; proxy: ProxyHeaders }
  | {
      kind: 'error';
      code: 'E_GATEWAY_UNAVAILABLE' | 'E_FIXTURE_MISSING' | 'E_BUDGET_BLOCKED';
      /** 429, 5xx and transport failures; never a budget refusal or a missing fixture. */
      retryable: boolean;
      retryAfterMs: number | null;
      proxy: ProxyHeaders;
    };

/** The exact body is fixed before the input guard and the reservation, so both measure what is sent. */
export type PreparedRequest = {
  /** UTF-8 length of the exact HTTP body, measured after serialisation and before sending (DEV-3 §4). */
  requestBytes: number;
  body: string;
  send(signal: AbortSignal): Promise<TransportOutcome>;
};

export type Transport = {
  origin: 'fixture' | 'live';
  /** What the cache key records as the route revision or fixture version. */
  revision(request: Pick<TransportRequest, 'task' | 'model' | 'tags'>): string;
  prepare(request: TransportRequest): PreparedRequest;
};
