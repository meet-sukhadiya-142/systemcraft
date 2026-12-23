// One fetch wrapper for every `/api` call: JSON in and out, the session cookie, and the §4 error envelope
// turned into an `ApiError` the UI can branch on by code.

export interface ErrorDetail {
  field?: string;
  [key: string]: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ErrorDetail[] = [],
    /** The server's `x-request-id`, for support and logs. */
    readonly requestId?: string,
    /** Seconds to wait before retrying, from `Retry-After` or the `429` details. */
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let onUnauthenticated: (() => void) | undefined;

/** Registers what happens when a signed-in call finds the session gone (expired or revoked). */
export const setOnUnauthenticated = (handler: typeof onUnauthenticated) =>
  void (onUnauthenticated = handler);

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export async function api<T>(
  method: Method,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'E_NETWORK', 'Cannot reach the server. Check your connection and retry.');
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const json: unknown = text ? safeJson(text) : undefined;
  if (!response.ok) {
    const envelope = (json ?? {}) as { code?: string; message?: string; details?: ErrorDetail[] };
    const details = envelope.details ?? [];
    const code = envelope.code ?? `HTTP_${response.status}`;
    // Account routes answer 401 as part of signing in and out; anywhere else it means the session ended.
    if (code === 'E_UNAUTHENTICATED' && !isAccountRoute(path)) onUnauthenticated?.();
    throw new ApiError(
      response.status,
      code,
      envelope.message ?? response.statusText ?? 'Request failed',
      details,
      response.headers.get('x-request-id') ?? undefined,
      retryAfter(response.headers.get('retry-after'), details),
    );
  }
  return json as T;
}

const isAccountRoute = (path: string) => path === '/api/me' || path.startsWith('/api/auth/');

function retryAfter(header: string | null, details: ErrorDetail[]): number | undefined {
  const fromHeader = header === null ? NaN : Number(header);
  if (Number.isFinite(fromHeader) && fromHeader >= 0) return fromHeader;
  const fromDetails = details.find((d) => typeof d.retryAfterSec === 'number')?.retryAfterSec;
  return typeof fromDetails === 'number' ? fromDetails : undefined;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const isApiError = (error: unknown, code?: string): error is ApiError =>
  error instanceof ApiError && (code === undefined || error.code === code);
