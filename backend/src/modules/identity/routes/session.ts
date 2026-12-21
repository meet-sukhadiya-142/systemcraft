import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError, SessionRequest, SessionResponse } from '@systemcraft/domain';
import type { AppConfig } from '../../../core/config/env.js';
import { requireAccess, scopeForCode, sessionExpiry, startSession } from '../access.js';
import type { LoginFailureLimiter } from '../../../core/security/rate-limit.js';
import { NoContent, errorResponses } from '../../../core/http/route-helpers.js';

// CONTRACTS §5.1 [GD-4]: an access code buys a 12 h encrypted HttpOnly cookie. Wrong codes count per IP; five in ten
// minutes block that IP with 429 and Retry-After. A malformed body (422) is not an attempt and does not count.

export type SessionRouteOptions = {
  config: AppConfig;
  loginLimiter: LoginFailureLimiter;
  now: () => number;
};

export const sessionRoutes: FastifyPluginAsyncZod<SessionRouteOptions> = async (app, options) => {
  app.post(
    '/api/session',
    {
      config: { public: true },
      schema: {
        tags: ['session'],
        summary: 'Exchange an access code for a session cookie',
        security: [],
        body: SessionRequest,
        response: { 204: NoContent, ...errorResponses },
      },
      onRequest: async (request) => {
        options.loginLimiter.assertAllowed(request.ip, options.now());
      },
    },
    async (request, reply) => {
      const scope = scopeForCode(request.body.accessCode, options.config);
      if (scope === null) {
        options.loginLimiter.recordFailure(request.ip, options.now());
        throw new AppError('E_ACCESS_DENIED', 'The access code is not valid', { status: 401 });
      }
      startSession(request, scope, options.now());
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/api/session',
    {
      schema: {
        tags: ['session'],
        summary: 'The current session',
        response: { 200: SessionResponse, ...errorResponses },
      },
    },
    async (request) => {
      const access = requireAccess(request);
      const expiresAt = sessionExpiry(request);
      if (expiresAt === null) {
        throw new AppError('E_UNAUTHENTICATED', 'Log in with the access code first');
      }
      return { scope: access.scope, expiresAt: expiresAt.toISOString() };
    },
  );

  app.delete(
    '/api/session',
    {
      schema: {
        tags: ['session'],
        summary: 'Log out and clear the cookie',
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      requireAccess(request);
      request.session.delete();
      return reply.code(204).send(null);
    },
  );
};
