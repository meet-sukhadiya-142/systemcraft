import OpenAI from 'openai';
import { type ProviderConfig, sdkBaseUrl } from '../provider.js';
import { createTrustedFetch } from '../tls.js';

// The only code that sends a request to a model endpoint. One OpenAI SDK client per provider configuration;
// the client owns retries (`maxRetries: 0`). Chat completions only.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  temperature?: number;
}

export interface ChatResponse {
  text: string | null;
  refusal: string | null;
  finishReason: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  /** `x-litellm-model-group` when present, else the response's model. */
  servedModel: string | null;
  /** `x-litellm-response-cost` in USD, when the proxy sends it. */
  proxyCostUsd: number | null;
}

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
        servedModel: response.headers.get('x-litellm-model-group') ?? data.model ?? null,
        proxyCostUsd: Number.isFinite(cost) && cost >= 0 ? cost : null,
      };
    },

    async listModels(options = {}) {
      const page = await client.models.list({ timeout: options.timeoutMs });
      return page.data.map((m) => m.id).sort();
    },
  };
}
