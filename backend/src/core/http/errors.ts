import {
  AppError,
  type ErrorDetail,
  type ErrorEnvelope,
  HTTP_ERROR_STATUS,
  type HttpErrorCode,
  ISSUE_CODE_PARAM,
} from '@systemcraft/domain';
import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

// CONTRACTS §4: every error leaves the server as the envelope; nothing internal reaches the body.

const envelope = (error: AppError): ErrorEnvelope => ({
  code: error.code,
  message: error.message,
  details: error.details,
  nodeId: error.nodeId,
  edgeId: error.edgeId,
});

const isHttpCode = (code: unknown): code is HttpErrorCode =>
  typeof code === 'string' && code in HTTP_ERROR_STATUS;

/** Zod failures by request part: body 422 (or the code a schema asks for), query 400, path 404. */
function fromValidation(error: FastifyError & { validation: unknown[] }): AppError {
  const issues = error.validation as {
    instancePath: string;
    message: string;
    params: Record<string, unknown> & { params?: Record<string, unknown> };
  }[];
  const details: ErrorDetail[] = issues.map((issue) => ({
    field: issue.instancePath === '/' ? '' : issue.instancePath,
    message: issue.message,
  }));
  switch (error.validationContext) {
    case 'params':
      return new AppError('E_NOT_FOUND', 'Not found.');
    case 'body': {
      const requested = issues
        .map((issue) => issue.params.params?.[ISSUE_CODE_PARAM])
        .find(isHttpCode);
      return new AppError(requested ?? 'E_VALIDATION', 'The request body is invalid.', { details });
    }
    default:
      return new AppError('E_BAD_REQUEST', 'The request is invalid.', { details });
  }
}

const BY_STATUS: Record<number, HttpErrorCode> = {
  401: 'E_UNAUTHENTICATED',
  404: 'E_NOT_FOUND',
  413: 'E_PAYLOAD_TOO_LARGE',
  429: 'E_RATE_LIMITED',
};

/** Maps anything thrown to an AppError. Unknown errors become 500 E_INTERNAL. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (hasZodFastifySchemaValidationErrors(error)) return fromValidation(error);
  const status = (error as FastifyError).statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const code = BY_STATUS[status] ?? 'E_BAD_REQUEST';
    // Fastify's own 4xx messages (bad JSON, wrong media type, body too large) are safe to return.
    return new AppError(code, (error as Error).message || 'Bad request.');
  }
  return new AppError('E_INTERNAL', 'Internal error.');
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const appError = toAppError(error);
    if (appError.status >= 500) request.log.error({ err: error }, 'request failed');
    else request.log.info({ code: appError.code }, 'request rejected');
    return reply.code(appError.status).send(envelope(appError));
  });
}

export const notFoundEnvelope = (): ErrorEnvelope =>
  envelope(new AppError('E_NOT_FOUND', 'Not found.'));
