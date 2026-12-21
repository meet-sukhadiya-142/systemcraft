import { isHttpErrorCode, type ErrorDetail, type HttpErrorCode } from '@systemcraft/domain';

// CONTRACTS §4: every non-2xx response becomes an ApiError carrying the envelope, the x-request-id header and, on 429,
// the Retry-After wait. Responses are typed by the domain schemas; the server validates them before sending.

export type ApiErrorInit = {
  status: number;
  code: HttpErrorCode;
  message: string;
  details?: ErrorDetail[];
  nodeId?: string | null;
  edgeId?: string | null;
  requestId?: string | null;
  retryAfterSec?: number | null;
};

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly code: HttpErrorCode;
  readonly details: ErrorDetail[];
  readonly nodeId: string | null;
  readonly edgeId: string | null;
  readonly requestId: string | null;
  /** Seconds to wait before retrying (429 only). */
  readonly retryAfterSec: number | null;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.nodeId = init.nodeId ?? null;
    this.edgeId = init.edgeId ?? null;
    this.requestId = init.requestId ?? null;
    this.retryAfterSec = init.retryAfterSec ?? null;
  }
}

export function isApiError(error: unknown, code?: HttpErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

/** The message to show for any failure, API or not. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.retryAfterSec !== null
      ? `${error.message} Try again in ${error.retryAfterSec} s.`
      : error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

// Session expiry: the first 401 E_UNAUTHENTICATED from a protected route marks the session expired and notifies the
// app shell, which redirects to /login while every store keeps its unsaved state in memory.
let sessionExpired = false;
let unauthenticatedHandler: ((error: ApiError) => void) | null = null;

export function isSessionExpired(): boolean {
  return sessionExpired;
}

export function clearSessionExpired(): void {
  sessionExpired = false;
}

export function setUnauthenticatedHandler(handler: ((error: ApiError) => void) | null): void {
  unauthenticatedHandler = handler;
}

const FALLBACK_CODES: Partial<Record<number, HttpErrorCode>> = {
  400: 'E_BAD_REQUEST',
  401: 'E_UNAUTHENTICATED',
  403: 'E_ACCESS_DENIED',
  404: 'E_NOT_FOUND',
  413: 'E_PAYLOAD_TOO_LARGE',
  422: 'E_VALIDATION',
  429: 'E_RATE_LIMITED',
  502: 'E_UNAVAILABLE',
  503: 'E_UNAVAILABLE',
  504: 'E_UNAVAILABLE',
};

function fallbackCode(status: number): HttpErrorCode {
  return FALLBACK_CODES[status] ?? (status >= 500 ? 'E_INTERNAL' : 'E_BAD_REQUEST');
}

function parseRetryAfter(header: string | null, details: readonly ErrorDetail[]): number | null {
  if (header !== null) {
    if (/^\d+$/.test(header.trim())) {
      return Number(header.trim());
    }
    const at = Date.parse(header);
    if (!Number.isNaN(at)) {
      return Math.max(0, Math.ceil((at - Date.now()) / 1000));
    }
  }
  for (const detail of details) {
    const value: unknown = detail['retryAfterSec'];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

type Envelope = {
  code: HttpErrorCode;
  message: string;
  details: ErrorDetail[];
  nodeId: string | null;
  edgeId: string | null;
};

function asEnvelope(body: unknown): Envelope | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const candidate = body as Partial<Record<keyof Envelope, unknown>>;
  if (
    typeof candidate.code !== 'string' ||
    !isHttpErrorCode(candidate.code) ||
    typeof candidate.message !== 'string'
  ) {
    return null;
  }
  return {
    code: candidate.code,
    message: candidate.message,
    details: Array.isArray(candidate.details) ? (candidate.details as ErrorDetail[]) : [],
    nodeId: typeof candidate.nodeId === 'string' ? candidate.nodeId : null,
    edgeId: typeof candidate.edgeId === 'string' ? candidate.edgeId : null,
  };
}

export async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const envelope = asEnvelope(body);
  const details = envelope?.details ?? [];
  return new ApiError({
    status: response.status,
    code: envelope?.code ?? fallbackCode(response.status),
    message: envelope?.message ?? `Unexpected response from the server (HTTP ${response.status})`,
    details,
    nodeId: envelope?.nodeId ?? null,
    edgeId: envelope?.edgeId ?? null,
    requestId: response.headers.get('x-request-id'),
    retryAfterSec:
      response.status === 429
        ? parseRetryAfter(response.headers.get('retry-after'), details)
        : null,
  });
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** False for the session probe: its 401 means "not logged in", not "expired mid-work". */
  reportUnauthenticated?: boolean;
};

export type ApiResponse<T> = { status: number; headers: Headers; data: T };

/** One API call. 2xx and 304 resolve; anything else rejects with an ApiError. */
export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    credentials: 'same-origin',
  };
  if (options.signal !== undefined) {
    init.signal = options.signal;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError({
      status: 0,
      code: 'E_UNAVAILABLE',
      message: 'The server could not be reached; check the connection and try again.',
    });
  }
  if (response.status === 304) {
    return { status: 304, headers: response.headers, data: undefined as T };
  }
  if (!response.ok) {
    const error = await toApiError(response);
    if (
      error.code === 'E_UNAUTHENTICATED' &&
      options.reportUnauthenticated !== false &&
      !sessionExpired
    ) {
      sessionExpired = true;
      const handler = unauthenticatedHandler;
      // After the caller's own error handling has run, so stores record the failure before the redirect.
      setTimeout(() => handler?.(error), 0);
    }
    throw error;
  }
  if (response.status === 204) {
    return { status: 204, headers: response.headers, data: undefined as T };
  }
  return { status: response.status, headers: response.headers, data: (await response.json()) as T };
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await apiRequest<T>(path, options)).data;
}
