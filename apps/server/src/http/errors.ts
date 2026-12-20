import type {
  FastifyError,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  FastifySchemaCompiler,
} from 'fastify';
import { isResponseSerializationError } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import {
  AppError,
  ErrorEnvelope,
  appErrorFromZod,
  isHttpErrorCode,
  type HttpErrorCode,
} from '@systemcraft/domain';
import { retryAfterOf } from '../security/rate-limit.js';
import { isApiPath, pathOf } from './paths.js';

// DEV-4 §3.1 steps 5 and 7: schema failures become 422 E_VALIDATION (413 E_GRAPH_TOO_LARGE, 422 E_TEXT_LIMIT) with
// JSON-Pointer details; typed AppErrors become the §4 envelope; anything else is 500 E_INTERNAL with no internals.

/** Validates with Zod and fails with the AppError itself, so pointers keep their exact path segments. */
export const validatorCompiler: FastifySchemaCompiler<z.ZodType> =
  ({ schema, httpPart }) =>
  (data) => {
    const result = schema.safeParse(data);
    if (result.success) {
      return { value: result.data };
    }
    const part = httpPart === 'querystring' ? 'query string' : (httpPart ?? 'request');
    return { error: appErrorFromZod(result.error, `The ${part} failed validation`) };
  };

const FASTIFY_STATUS_CODES: Partial<Record<number, HttpErrorCode>> = {
  404: 'E_NOT_FOUND',
  413: 'E_PAYLOAD_TOO_LARGE',
  429: 'E_RATE_LIMITED',
};

const FASTIFY_MESSAGES: Partial<Record<HttpErrorCode, string>> = {
  E_PAYLOAD_TOO_LARGE: 'Request bodies are limited to 1 MB',
  E_NOT_FOUND: 'Not found',
  E_RATE_LIMITED: 'Too many requests; try again later',
};

function isFastifyError(error: unknown): error is FastifyError {
  return error instanceof Error && typeof (error as Partial<FastifyError>).code === 'string';
}

/** The HTTP-facing AppError for anything a handler, hook or plugin threw; null means an internal failure. */
export function toHttpError(error: unknown): AppError | null {
  if (error instanceof AppError) {
    return isHttpErrorCode(error.code) && error.status !== undefined ? error : null;
  }
  if (isResponseSerializationError(error)) {
    return null;
  }
  if (isFastifyError(error)) {
    const status = error.statusCode ?? 500;
    if (status >= 500) {
      return null;
    }
    const code = FASTIFY_STATUS_CODES[status] ?? 'E_BAD_REQUEST';
    // Fastify's own 4xx messages (malformed JSON, unsupported media type) describe the request, not internals.
    return new AppError(code, FASTIFY_MESSAGES[code] ?? error.message, { cause: error });
  }
  return null;
}

export function errorEnvelope(error: AppError): ErrorEnvelope {
  return ErrorEnvelope.parse(error.toEnvelope());
}

export function sendError(reply: FastifyReply, error: AppError): FastifyReply {
  const retryAfter = error.code === 'E_RATE_LIMITED' ? retryAfterOf(error) : null;
  if (retryAfter !== null && !reply.hasHeader('retry-after')) {
    reply.header('retry-after', String(retryAfter));
  }
  return reply.code(error.status ?? 500).send(errorEnvelope(error));
}

const INTERNAL = new AppError('E_INTERNAL', 'Internal server error');

export function registerErrorHandling(app: FastifyInstance, notFound: NotFoundFallback): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const httpError = toHttpError(error);
    if (httpError === null) {
      request.log.error({ err: error }, 'request failed');
      return sendError(reply, INTERNAL);
    }
    if (httpError.status !== undefined && httpError.status >= 500) {
      request.log.warn({ err: error, code: httpError.code }, 'request unavailable');
    }
    return sendError(reply, httpError);
  });

  app.setNotFoundHandler(async (request, reply) => {
    const isPage =
      (request.method === 'GET' || request.method === 'HEAD') && !isApiPath(request.url);
    if (isPage && notFound !== null) {
      return notFound(reply);
    }
    return sendError(
      reply,
      new AppError('E_NOT_FOUND', `No route for ${request.method} ${pathOf(request.url)}`),
    );
  });
}

/** Serves the SPA shell for client-side routes; null when no web build is mounted (development). */
export type NotFoundFallback =
  ((reply: FastifyReply) => FastifyReply | Promise<FastifyReply>) | null;
