import OpenAI from 'openai';
import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions';
import { isGatewayOrigin } from '../config.js';
import {
  NO_PROXY_HEADERS,
  type PreparedRequest,
  type ProxyHeaders,
  type Transport,
  type TransportOutcome,
  type TransportRequest,
  type Usage,
} from '../port.js';
import { utf8Bytes } from '../tokens.js';

// Direct transport (DEV-3 §4, A§10.2): the openai SDK against the organisers' LiteLLM proxy (LLM_PROVIDER=crest) or, for
// local testing with a developer's own key, the public OpenAI API (LLM_PROVIDER=openai, provider.ts). The SDK base is
// the origin plus /v1, exactly once; the SDK never retries (the client is the one retry owner); TLS trusts the CA bundle
// Node loads from NODE_EXTRA_CA_CERTS at start and is never disabled. Only this file imports `openai`.

/** What the transport needs from an SDK client; tests inject a fake, so no test touches the network. */
export type ChatClient = {
  complete(
    body: ChatRequestBody,
    signal: AbortSignal,
  ): Promise<{ data: ChatCompletionLike; headers: HeadersLike }>;
};

export type ClientOptions = { baseURL: string; apiKey: string; maxRetries: 0; timeout: number };
export type CreateChatClient = (options: ClientOptions) => ChatClient;

export type HeadersLike = { get(name: string): string | null };

export type ChatRequestBody = {
  model: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  /** The output cap travels in exactly one of these (DirectTransportOptions.tokenLimitParam). */
  max_tokens?: number;
  max_completion_tokens?: number;
  temperature?: number;
  response_format:
    | {
        type: 'json_schema';
        json_schema: { name: string; schema: Record<string, unknown>; strict: true };
      }
    | { type: 'json_object' };
};

export type ChatCompletionLike = {
  choices: {
    finish_reason: string | null;
    message: { content: string | null; refusal?: string | null };
  }[];
  usage?: { prompt_tokens: number; completion_tokens: number } | null;
};

/** The shape of an SDK error (`OpenAI.APIError` and its connection and timeout subclasses). */
export type TransportErrorLike = {
  status?: number | undefined;
  headers?: HeadersLike | undefined;
  type?: string | undefined;
  code?: string | null | undefined;
  message?: string;
};

/** The SDK base URL: the approved HTTPS origin (no path, no trailing slash, no /v1) plus /v1, once. */
export function sdkBaseUrl(origin: string): string {
  if (!isGatewayOrigin(origin)) {
    throw new TypeError('LLM_BASE_URL must be an HTTPS origin with no path, trailing slash or /v1');
  }
  return `${origin}/v1`;
}

export const createOpenAiClient: CreateChatClient = (options) => {
  const client = new OpenAI(options);
  return {
    async complete(body, signal) {
      const params: ChatCompletionCreateParamsNonStreaming = body;
      const { data, response } = await client.chat.completions
        .create(params, { signal })
        .withResponse();
      return { data, headers: response.headers };
    },
  };
};

function intHeader(headers: HeadersLike, name: string): number | null {
  const value = headers.get(name);
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

export function proxyHeaders(headers: HeadersLike | undefined): ProxyHeaders {
  if (headers === undefined) return NO_PROXY_HEADERS;
  return {
    callId: headers.get('x-litellm-call-id'),
    responseCostUsd: headers.get('x-litellm-response-cost'),
    attemptedRetries: intHeader(headers, 'x-litellm-attempted-retries'),
    attemptedFallbacks: intHeader(headers, 'x-litellm-attempted-fallbacks'),
    modelGroup: headers.get('x-litellm-model-group'),
    modelId: headers.get('x-litellm-model-id'),
    keySpendUsd: headers.get('x-litellm-key-spend'),
  };
}

function retryAfterMs(headers: HeadersLike | undefined): number | null {
  const value = headers?.get('retry-after');
  if (value === undefined || value === null) return null;
  if (/^\d+(?:\.\d+)?$/.test(value.trim())) return Math.ceil(Number(value) * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/**
 * A budget refusal is final (E_BUDGET_BLOCKED, never retried): LiteLLM's budget_exceeded, or OpenAI's 429
 * insufficient_quota, which no retry can fix. Other 429s, 5xx and transport failures retry.
 */
export function classifyError(error: TransportErrorLike): TransportOutcome {
  const proxy = proxyHeaders(error.headers);
  const budget =
    error.type === 'budget_exceeded' ||
    error.code === 'budget_exceeded' ||
    error.code === 'insufficient_quota' ||
    (error.status !== undefined && error.status < 500 && /budget/i.test(error.message ?? ''));
  if (budget) {
    return { kind: 'error', code: 'E_BUDGET_BLOCKED', retryable: false, retryAfterMs: null, proxy };
  }
  const retryable = error.status === undefined || error.status === 429 || error.status >= 500;
  return {
    kind: 'error',
    code: 'E_GATEWAY_UNAVAILABLE',
    retryable,
    retryAfterMs: retryable ? retryAfterMs(error.headers) : null,
    proxy,
  };
}

function usageOf(data: ChatCompletionLike): Usage | null {
  const usage = data.usage;
  if (usage === undefined || usage === null) return null;
  return { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
}

export function completionOutcome(
  data: ChatCompletionLike,
  headers: HeadersLike,
): TransportOutcome {
  const proxy = proxyHeaders(headers);
  const usage = usageOf(data);
  const choice = data.choices[0];
  if (choice === undefined) {
    return { kind: 'completion', content: '', finish: 'stop', usage, proxy };
  }
  const refusal = choice.message.refusal;
  if ((refusal !== undefined && refusal !== null) || choice.finish_reason === 'content_filter') {
    return { kind: 'refusal', usage, proxy };
  }
  return {
    kind: 'completion',
    content: choice.message.content ?? '',
    finish: choice.finish_reason === 'length' ? 'length' : 'stop',
    usage,
    proxy,
  };
}

export type DirectTransportOptions = {
  /** LLM_BASE_URL: the approved origin without /v1. */
  baseUrl: string;
  apiKey: string;
  /** LLM_API_KEY_DEMO when issued: demo-tagged calls use it; otherwise every call uses the main key. */
  apiKeyDemo: string | null;
  timeoutMs: number;
  /** Routes that support strict JSON Schema output; the others use JSON-only mode with the same local validation. */
  strictSchema: (model: string) => boolean;
  /** Low temperature only where the route supports it; null leaves the provider default. */
  temperature: (model: string) => number | null;
  /**
   * Where the output cap goes: `max_tokens` for the gateway (default); `max_completion_tokens` for the OpenAI API,
   * whose current models refuse `max_tokens`.
   */
  tokenLimitParam?: 'max_tokens' | 'max_completion_tokens';
  createClient?: CreateChatClient;
};

export function createDirectTransport(options: DirectTransportOptions): Transport {
  const create = options.createClient ?? createOpenAiClient;
  const baseURL = sdkBaseUrl(options.baseUrl);
  const main = create({
    baseURL,
    apiKey: options.apiKey,
    maxRetries: 0,
    timeout: options.timeoutMs,
  });
  const demo =
    options.apiKeyDemo === null
      ? main
      : create({ baseURL, apiKey: options.apiKeyDemo, maxRetries: 0, timeout: options.timeoutMs });

  function bodyFor(request: TransportRequest): ChatRequestBody {
    const temperature = options.temperature(request.model);
    return {
      model: request.model,
      messages: request.messages.map(({ role, content }) => ({ role, content })),
      ...(options.tokenLimitParam === 'max_completion_tokens'
        ? { max_completion_tokens: request.outputCap }
        : { max_tokens: request.outputCap }),
      ...(temperature === null ? {} : { temperature }),
      response_format: options.strictSchema(request.model)
        ? {
            type: 'json_schema',
            json_schema: { name: request.schemaName, schema: request.jsonSchema, strict: true },
          }
        : { type: 'json_object' },
    };
  }

  return {
    origin: 'live',
    revision: ({ model }) => `live:${model}`,
    prepare(request): PreparedRequest {
      const payload = bodyFor(request);
      // The SDK serialises this same object with JSON.stringify, so these are the bytes it sends.
      const body = JSON.stringify(payload);
      const client = request.keyClass === 'demo' ? demo : main;
      return {
        body,
        requestBytes: utf8Bytes(body),
        async send(signal) {
          try {
            const { data, headers } = await client.complete(payload, signal);
            return completionOutcome(data, headers);
          } catch (error) {
            return classifyError(error as TransportErrorLike);
          }
        },
      };
    },
  };
}
