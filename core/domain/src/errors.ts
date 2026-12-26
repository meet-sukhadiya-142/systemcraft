// CONTRACTS §4: the error-code registry and the typed AppError every layer throws.

/** Codes answered over HTTP by the server, with their status (CONTRACTS §4 table). */
export const HTTP_ERROR_STATUS = {
  E_BAD_REQUEST: 400,
  E_UNAUTHENTICATED: 401,
  E_ACCESS_DENIED: 401,
  E_INVALID_CREDENTIALS: 401,
  E_FORBIDDEN_ROLE: 403,
  E_FEATURE_DISABLED: 404,
  E_NOT_FOUND: 404,
  E_INVITE_INVALID: 404,
  E_STALE_PARENT: 409,
  E_HEAD_CHANGED: 409,
  E_EMAIL_TAKEN: 409,
  E_LAST_OWNER: 409,
  E_DEFAULT_WORKSPACE: 409,
  E_STALE_REQUIREMENT: 409,
  E_IDEMPOTENCY_CONFLICT: 409,
  E_JOB_STATE: 409,
  E_UNSAVED_EDITS: 409,
  E_PROOF_STALE: 409,
  E_REPLAY_MISMATCH: 409,
  E_PROVIDER_KEY_REQUIRED: 409,
  E_PAYLOAD_TOO_LARGE: 413,
  E_GRAPH_TOO_LARGE: 413,
  E_VALIDATION: 422,
  E_GRAPH_INVALID: 422,
  E_TEXT_LIMIT: 422,
  E_WEAK_PASSWORD: 422,
  E_UNKNOWN_VARIANT: 422,
  E_BUNDLE_MISSING: 422,
  E_SETTING_INVALID: 422,
  E_PROVIDER_KEY_INVALID: 422,
  E_RATE_LIMITED: 429,
  E_WORKSPACE_QUOTA: 429,
  E_ENGINE_TIMEOUT: 503,
  E_UNAVAILABLE: 503,
  E_PROVIDER_UNREACHABLE: 503,
  E_INTERNAL: 500,
} as const;

export type HttpErrorCode = keyof typeof HTTP_ERROR_STATUS;

/** Codes that never become an HTTP status of their own: engine issues, job errors, candidate reasons. */
export const NON_HTTP_ERROR_CODES = [
  'E_UNKNOWN_TYPE',
  'E_CONFIG_RANGE',
  'E_NO_ENTRY',
  'E_DANGLING_EDGE',
  'E_SELF_LOOP',
  'E_DUP_EDGE',
  'E_EDGE_PAIR',
  'E_CYCLE',
  'W_UNREACHABLE',
  'W_NO_CONSUMER',
  'E_CACHE_NO_BACKING',
  'E_NO_WRITE_PATH',
  'E_CACHE_WRITE_ROUTE',
  'E_WORKLOAD_RANGE',
  'I_WEIGHTS_NORMALISED',
  'E_ROUTING',
  'E_LIMIT',
  'I_CACHE_ASIDE',
  'I_FAILURE_EFFECT',
  'I_VARIANT_RENAMED',
  'E_NUMERIC_RANGE',
  'E_PRICE_MISSING',
  'E_CONTEXT_LIMIT',
  'E_FIXTURE_MISSING',
  'E_PLAN_INVALID',
  'E_SCHEMA_INVALID',
  'E_CLAIMS_WITHHELD',
  'E_BUDGET_BLOCKED',
  'E_GATEWAY_UNAVAILABLE',
  'E_REFUSED',
  'E_INCOMPLETE_RESPONSE',
  'E_MOVE_PRECONDITION',
  'E_MOVE_BLOCKED',
  'E_MOVE_UNKNOWN',
  'E_LEASE_EXPIRED',
  'E_DEADLINE',
  'E_STALE_ATTEMPT',
  'E_ALLOWANCE_EXHAUSTED',
  'E_RATES_UNCONFIRMED',
  'E_LEDGER_UNRECONCILED',
  'E_BOUND_EXCEEDED',
  'E_ROUTE_UNAVAILABLE',
  'E_PROVIDER_KEY_REVOKED',
] as const;

export type ErrorCode = HttpErrorCode | (typeof NON_HTTP_ERROR_CODES)[number];

export const ERROR_CODES: readonly ErrorCode[] = [
  ...(Object.keys(HTTP_ERROR_STATUS) as HttpErrorCode[]),
  ...NON_HTTP_ERROR_CODES,
];

/** One `details[]` item; `field` is a JSON Pointer when the problem has a location. */
export type ErrorDetail = { field?: string } & Record<string, unknown>;

/** A typed error the server maps to the CONTRACTS §4 envelope. `status` defaults to the registry. */
export class AppError extends Error {
  readonly code: HttpErrorCode;
  readonly status: number;
  readonly details: ErrorDetail[];
  readonly nodeId: string | null;
  readonly edgeId: string | null;

  constructor(
    code: HttpErrorCode,
    message: string,
    options: {
      details?: ErrorDetail[];
      status?: number;
      nodeId?: string | null;
      edgeId?: string | null;
    } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = options.status ?? HTTP_ERROR_STATUS[code];
    this.details = options.details ?? [];
    this.nodeId = options.nodeId ?? null;
    this.edgeId = options.edgeId ?? null;
  }
}

/**
 * Key a schema puts in a Zod issue's `params` to ask the server for a specific code instead of
 * `E_VALIDATION` (for example `E_TEXT_LIMIT`, `E_GRAPH_TOO_LARGE`).
 */
export const ISSUE_CODE_PARAM = 'appCode';
