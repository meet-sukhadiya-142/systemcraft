import { AppError, sessionInfoSchema, sessionRequestSchema } from '@systemcraft/domain';
import type { ModuleContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { rateLimited } from '#core/security/rate-limit.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { SESSION_COOKIE, SESSION_TTL_MS, scopeFor, sealSession } from '../access.js';

// CONTRACTS §5.1: POST, GET and DELETE /api/session.
export const sessionRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (
  app,
  { ctx },
) => {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: '/',
    secure: ctx.env.appEnv !== 'local',
  };
  const config = { public: true };

  app.post(
    '/api/session',
    { config, schema: { body: sessionRequestSchema } },
    async (request, reply) => {
      const key = `ip:${request.ip}`;
      const retryAfter = ctx.limiters.login.retryAfter(key);
      if (retryAfter) {
        reply.header('retry-after', String(retryAfter));
        throw rateLimited(retryAfter);
      }
      const scope = scopeFor(request.body.accessCode, ctx);
      if (!scope) {
        ctx.limiters.login.hit(key);
        throw new AppError('E_ACCESS_DENIED', 'The access code is not valid.');
      }
      const claims = { sid: newId('sid'), scope, issuedAt: Date.now() };
      reply.setCookie(SESSION_COOKIE, sealSession(claims, ctx.env.sessionKey), {
        ...cookieOptions,
        maxAge: SESSION_TTL_MS / 1000,
      });
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/session',
    { config, schema: { response: { 200: sessionInfoSchema } } },
    async (request) => {
      if (!request.session) throw new AppError('E_UNAUTHENTICATED', 'Not signed in.');
      return {
        scope: request.session.scope,
        expiresAt: new Date(request.session.issuedAt + SESSION_TTL_MS).toISOString(),
      };
    },
  );

  app.delete('/api/session', { config }, async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return reply.code(204).send();
  });
};
