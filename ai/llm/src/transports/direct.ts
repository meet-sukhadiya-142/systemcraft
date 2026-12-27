import OpenAI from 'openai';
import { type ProviderConfig, sdkBaseUrl } from '../provider.js';
import { createTrustedFetch } from '../tls.js';

// The only code that sends a request to a model endpoint. One OpenAI SDK client per provider configuration;
// the client owns retries (`maxRetries: 0`). Chat completions only.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** `response_format`: JSON-only mode, or strict JSON Schema output where the route supports it (LLM-FR-16). */
export type ResponseFormat =
  | { type: 'json_object' }
  | { type: 'json_schema'; json_schema: { name: string; schema: object; strict: true } };

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  temperature?: number;
  responseFormat?: ResponseFormat;
}

/** The LiteLLM attempt, deployment and call headers (module 09 strict spend accounting, probe header check). */
export interface ProxyHeaders {
  /** Null when the header is absent: an omitted attempt count is never read as 0. */
  attemptedRetries: number | null;
  attemptedFallbacks: number | null;
  modelId: string | null;
  callId: string | null;
  keySpendUsd: number | null;
}

export interface ChatResponse {
  text: string | null;
  refusal: string | null;
  finishReason: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  /** The part of the output tokens spent on thinking; null when the provider does not say. */
  reasoningTokens?: number | null;
  /** `x-litellm-model-group` when present, else the response's model. */
  servedModel: string | null;
  /** `x-litellm-response-cost` in USD, when the proxy sends it. */
  proxyCostUsd: number | null;
  proxy: ProxyHeaders;
}

const count = (value: string | null): number | null => {
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
};
const amount = (value: string | null): number | null => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export interface DirectTransport {
  /** The exact JSON body sent for a request; its UTF-8 length bounds the billed input. */
  body(request: ChatRequest): string;
  chat(
    request: ChatRequest,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<ChatResponse>;
  listModels(options?: { timeoutMs?: number }): Promise<string[]>;
}

export function createDirectTransport(provider: ProviderConfig): DirectTransport {
  const client = new OpenAI({
    apiKey: provider.apiKey,
    baseURL: sdkBaseUrl(provider.baseUrl),
    maxRetries: 0,
    fetch: createTrustedFetch(provider.caFiles),
  });

  const params = (request: ChatRequest) => ({
    model: request.model,
    messages: request.messages,
    [provider.tokenParam]: request.maxOutputTokens,
    ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.responseFormat ? { response_format: request.responseFormat } : {}),
  });

  return {
    body: (request) => JSON.stringify(params(request)),

    async chat(request, options = {}) {
      const { data, response } = await client.chat.completions
        .create(params(request) as unknown as OpenAI.ChatCompletionCreateParamsNonStreaming, {
          timeout: options.timeoutMs,
          signal: options.signal,
        })
        .withResponse();
      const choice = data.choices[0];
      const cost = Number.parseFloat(response.headers.get('x-litellm-response-cost') ?? '');
      return {
        text: choice?.message.content ?? null,
        refusal: choice?.message.refusal ?? null,
        finishReason: choice?.finish_reason ?? null,
        usage: data.usage
          ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens }
          : null,
        reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens ?? null,
        servedModel: response.headers.get('x-litellm-model-group') ?? data.model ?? null,
        proxyCostUsd: Number.isFinite(cost) && cost >= 0 ? cost : null,
        proxy: {
          attemptedRetries: count(response.headers.get('x-litellm-attempted-retries')),
          attemptedFallbacks: count(response.headers.get('x-litellm-attempted-fallbacks')),
          modelId: response.headers.get('x-litellm-model-id'),
          callId: response.headers.get('x-litellm-call-id'),
          keySpendUsd: amount(response.headers.get('x-litellm-key-spend')),
        },
      };
    },

    async listModels(options = {}) {
      const page = await client.models.list({ timeout: options.timeoutMs });
      return page.data.map((m) => m.id).sort();
    },
  };
}
