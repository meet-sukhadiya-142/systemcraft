import { z } from 'zod';
import { formatPointer } from './pointer.js';

// CONTRACTS §4. HTTP codes with their status; E_ACCESS_DENIED is 401 for a wrong access code and 403 for a
// session that lacks permission. E_REPLAY_MISMATCH is a job error and also 409 on publish.
export const HTTP_ERROR_STATUSES = {
  E_BAD_REQUEST: [400],
  E_UNAUTHENTICATED: [401],
  E_ACCESS_DENIED: [401, 403],
  E_NOT_FOUND: [404],
  E_STALE_PARENT: [409],
  E_HEAD_CHANGED: [409],
  E_STALE_REQUIREMENT: [409],
  E_IDEMPOTENCY_CONFLICT: [409],
  E_JOB_STATE: [409],
  E_UNSAVED_EDITS: [409],
  E_PROOF_STALE: [409],
  E_REPLAY_MISMATCH: [409],
  E_PAYLOAD_TOO_LARGE: [413],
  E_GRAPH_TOO_LARGE: [413],
  E_VALIDATION: [422],
  E_GRAPH_INVALID: [422],
  E_TEXT_LIMIT: [422],
  E_UNKNOWN_VARIANT: [422],
  E_BUNDLE_MISSING: [422],
  E_RATE_LIMITED: [429],
  E_ENGINE_TIMEOUT: [503],
  E_UNAVAILABLE: [503],
  E_INTERNAL: [500],
} as const satisfies Record<string, readonly [number, ...number[]]>;

export type HttpErrorCode = keyof typeof HTTP_ERROR_STATUSES;
export const HTTP_ERROR_CODES = Object.keys(HTTP_ERROR_STATUSES) as [
  HttpErrorCode,
  ...HttpErrorCode[],
];

/** Graph validation issues (engine V1–V11, R-CA, cost). */
export const ENGINE_ISSUE_CODES = [
  'E_UNKNOWN_TYPE',
  'E_UNKNOWN_VARIANT',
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
  'E_NUMERIC_RANGE',
  'E_PRICE_MISSING',
] as const;

/** Job errors and gate details from `ai`, `llm` and `quality`. */
export const AI_ERROR_CODES = [
  'E_CONTEXT_LIMIT',
  'E_FIXTURE_MISSING',
  'E_PLAN_INVALID',
  'E_SCHEMA_INVALID',
  'E_CLAIMS_WITHHELD',
  'E_BUDGET_BLOCKED',
  'E_GATEWAY_UNAVAILABLE',
  'E_REFUSED',
  'E_INCOMPLETE_RESPONSE',
] as const;

/** Candidate reasons from `optimizer`. */
export const MOVE_ERROR_CODES = [
  'E_MOVE_PRECONDITION',
  'E_MOVE_BLOCKED',
  'E_MOVE_UNKNOWN',
] as const;

/** Server job runner, budget, ledger, routes and replay. */
export const JOB_ERROR_CODES = [
  'E_LEASE_EXPIRED',
  'E_DEADLINE',
  'E_STALE_ATTEMPT',
  'E_RATES_UNCONFIRMED',
  'E_LEDGER_UNRECONCILED',
  'E_BOUND_EXCEEDED',
  'E_ROUTE_UNAVAILABLE',
  'E_REPLAY_MISMATCH',
] as const;

export type ErrorCode =
  | HttpErrorCode
  | (typeof ENGINE_ISSUE_CODES)[number]
  | (typeof AI_ERROR_CODES)[number]
  | (typeof MOVE_ERROR_CODES)[number]
  | (typeof JOB_ERROR_CODES)[number];

export const ERROR_CODES = [
  ...new Set<ErrorCode>([
    ...HTTP_ERROR_CODES,
    ...ENGINE_ISSUE_CODES,
    ...AI_ERROR_CODES,
    ...MOVE_ERROR_CODES,
    ...JOB_ERROR_CODES,
  ]),
] as [ErrorCode, ...ErrorCode[]];

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export const HttpErrorCodeSchema = z.enum(HTTP_ERROR_CODES);

export function isHttpErrorCode(code: string): code is HttpErrorCode {
  return Object.hasOwn(HTTP_ERROR_STATUSES, code);
}

/** Free-form detail object; `field` is a JSON Pointer when applicable. Graph validation sends `Issue` objects. */
export const ErrorDetail = z.looseObject({ field: z.string().optional() });
export type ErrorDetail = z.infer<typeof ErrorDetail>;

/** The body of every non-2xx JSON response (A§7.2). */
export const ErrorEnvelope = z.strictObject({
  code: HttpErrorCodeSchema,
  message: z.string(),
  details: z.array(ErrorDetail),
  nodeId: z.string().nullable(),
  edgeId: z.string().nullable(),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelope>;

export type AppErrorOptions = {
  details?: ErrorDetail[];
  nodeId?: string | null;
  edgeId?: string | null;
  /** Only a status listed for the code in HTTP_ERROR_STATUSES, e.g. 403 for E_ACCESS_DENIED. */
  status?: number;
  cause?: unknown;
};

export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  /** HTTP status for codes in HTTP_ERROR_STATUSES; undefined for job, engine and gate codes. */
  readonly status: number | undefined;
  readonly details: ErrorDetail[];
  readonly nodeId: string | null;
  readonly edgeId: string | null;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    const allowed: readonly number[] | undefined = isHttpErrorCode(code)
      ? HTTP_ERROR_STATUSES[code]
      : undefined;
    if (options.status !== undefined && !allowed?.includes(options.status)) {
      throw new TypeError(`Status ${options.status} is not defined for ${code}`);
    }
    this.code = code;
    this.status = options.status ?? allowed?.[0];
    this.details = options.details ?? [];
    this.nodeId = options.nodeId ?? null;
    this.edgeId = options.edgeId ?? null;
  }

  /** The §4 envelope; codes without an HTTP mapping must be translated by the caller first. */
  toEnvelope(): ErrorEnvelope {
    if (!isHttpErrorCode(this.code)) {
      throw new TypeError(`${this.code} has no HTTP mapping`);
    }
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      nodeId: this.nodeId,
      edgeId: this.edgeId,
    };
  }
}

const SCHEMA_APP_CODES = ['E_GRAPH_TOO_LARGE', 'E_TEXT_LIMIT'] as const;

function appCodeOf(issue: z.core.$ZodIssue): HttpErrorCode {
  const code: unknown = issue.code === 'custom' ? issue.params?.['appCode'] : undefined;
  return SCHEMA_APP_CODES.find((known) => known === code) ?? 'E_VALIDATION';
}

/**
 * Maps a failed parse of a request body to one AppError. Precedence follows §5.5: a schema violation
 * (E_VALIDATION, 422), then graph limits (E_GRAPH_TOO_LARGE, 413), then text limits (E_TEXT_LIMIT, 422).
 */
export function appErrorFromZod(
  error: z.ZodError,
  message = 'Request body failed validation',
): AppError {
  const codes = new Set(error.issues.map(appCodeOf));
  const code: HttpErrorCode =
    codes.size === 0 || codes.has('E_VALIDATION')
      ? 'E_VALIDATION'
      : codes.has('E_GRAPH_TOO_LARGE')
        ? 'E_GRAPH_TOO_LARGE'
        : 'E_TEXT_LIMIT';
  const details = error.issues.map((issue) => ({
    field: formatPointer(issue.path.map((key) => (typeof key === 'symbol' ? String(key) : key))),
    code: appCodeOf(issue),
    message: issue.message,
  }));
  return new AppError(code, message, { details });
}
