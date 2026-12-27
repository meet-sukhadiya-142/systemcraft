import OpenAI from 'openai';
import type { ProviderConfig } from './provider.js';
import { type RouteVerification, verifyRoutes } from './routes.js';
import { CaBundleError, createTrustedFetch } from './tls.js';
import { createDirectTransport, type DirectTransport } from './transports/direct.js';

// Connection check and discovery (module 09 §2.3): `GET /v1/models` costs no tokens.
// Failures are reduced to a reason and an HTTP status; provider messages can echo part of the key, so they are dropped.

export type FailureReason =
  'tls' | 'connect' | 'timeout' | 'auth' | 'rate_limited' | 'http' | 'config';

export interface Failure {
  reason: FailureReason;
  status: number | null;
  /** Low-level error code (for example `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`), never a message. */
  code: string | null;
}

export const NEXT_STEP: Record<FailureReason, string> = {
  tls: 'certificate not trusted: add the CA (Crest gateway CA, or the corporate root) to LLM_CA_BUNDLE',
  connect: 'endpoint unreachable: check LLM_BASE_URL, DNS or the host mapping, VPN and proxy',
  timeout: 'no answer in time: check the network path and VPN',
  auth: 'key rejected: check LLM_API_KEY belongs to this endpoint',
  rate_limited: 'rate limited or out of budget: wait, or check the key budget',
  http: 'unexpected HTTP status from the endpoint',
  config: 'invalid configuration: check LLM_CA_BUNDLE',
};

const TLS_CODES = /CERT|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|ERR_TLS|DEPTH_ZERO|ERR_SSL/;

function causeCode(error: unknown): string | null {
  for (
    let e: unknown = error, depth = 0;
    e && depth < 6;
    e = (e as { cause?: unknown }).cause, depth++
  ) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && code !== '' && !/^\d+$/.test(code)) return code;
  }
  return null;
}

/** Statuses and failures a client retry may help with (module 09 client specification). */
export const isRetryable = (failure: Failure): boolean =>
  failure.reason === 'rate_limited' ||
  failure.reason === 'timeout' ||
  failure.reason === 'connect' ||
  (failure.reason === 'http' && failure.status !== null && failure.status >= 500);

/**
 * A provider's budget refusal (LiteLLM `budget_exceeded`, OpenAI `insufficient_quota`): never retried, and the attempt
 * ends `blocked` with E_BUDGET_BLOCKED (module 09 client specification).
 */
export function isBudgetRefusal(
  error: unknown,
  failure: Failure = classifyFailure(error),
): boolean {
  const type = (error as { type?: unknown } | null)?.type;
  return (
    type === 'budget_exceeded' ||
    failure.code === 'budget_exceeded' ||
    failure.code === 'insufficient_quota'
  );
}

/** `Retry-After` of a provider error in milliseconds (seconds or an HTTP date); null when absent. */
export function retryAfterMs(error: unknown, now: number = Date.now()): number | null {
  const headers = (error as { headers?: unknown } | null)?.headers;
  // The SDK's headers come from whichever fetch it used (undici's with an extra CA), so duck-type them.
  const value =
    headers && typeof (headers as { get?: unknown }).get === 'function'
      ? (headers as { get(name: string): string | null }).get('retry-after')
      : headers && typeof headers === 'object'
        ? ((headers as Record<string, unknown>)['retry-after'] ?? null)
        : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** Classifies an SDK or network error without keeping its message. */
export function classifyFailure(error: unknown): Failure {
  if (error instanceof CaBundleError) return { reason: 'config', status: null, code: null };
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return { reason: 'timeout', status: null, code: null };
  }
  if (error instanceof OpenAI.APIError && typeof error.status === 'number') {
    const status = error.status;
    const reason =
      status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate_limited' : 'http';
    const code = typeof error.code === 'string' && !/^\d+$/.test(error.code) ? error.code : null;
    return { reason, status, code };
  }
  const code = causeCode(error);
  if ((error as Error)?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT') {
    return { reason: 'timeout', status: null, code };
  }
  return { reason: code && TLS_CODES.test(code) ? 'tls' : 'connect', status: null, code };
}

export type CheckResult =
  | ({ ok: true; models: string[]; latencyMs: number } & RouteVerification)
  | ({ ok: false; latencyMs: number } & Failure);

/** Lists the endpoint's models and checks every routed model against the list. Never throws. */
export async function checkConnection(
  provider: ProviderConfig,
  transport?: DirectTransport,
): Promise<CheckResult> {
  const started = performance.now();
  const latency = () => Math.round(performance.now() - started);
  try {
    const t = transport ?? createDirectTransport(provider);
    const models = await t.listModels({ timeoutMs: provider.checkTimeoutMs });
    return { ok: true, models, latencyMs: latency(), ...verifyRoutes(provider.efforts, models) };
  } catch (error) {
    return { ok: false, latencyMs: latency(), ...classifyFailure(error) };
  }
}

/**
 * `GET /v1/model/info` (LiteLLM; free): deployment ID → model name, which tells which model answered a call
 * (`x-litellm-model-id`). Null when the key may not read it or the endpoint has no such route.
 */
export async function readModelInfo(provider: ProviderConfig): Promise<Map<string, string> | null> {
  try {
    const trusted = createTrustedFetch(provider.caFiles) ?? fetch;
    const response = await trusted(`${provider.baseUrl}/v1/model/info`, {
      headers: { authorization: `Bearer ${provider.apiKey}` },
      signal: AbortSignal.timeout(provider.checkTimeoutMs),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      data?: { model_name?: unknown; model_info?: { id?: unknown } }[];
    };
    const map = new Map<string, string>();
    for (const entry of body.data ?? []) {
      if (typeof entry.model_name === 'string' && typeof entry.model_info?.id === 'string') {
        map.set(entry.model_info.id, entry.model_name);
      }
    }
    return map.size > 0 ? map : null;
  } catch {
    return null;
  }
}
