import { healthzSchema, readyzSchema } from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from './context.js';

// CONTRACTS §5.2. /healthz: the process is alive. /readyz: every registered check is ok.
export const healthRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (app, { ctx }) => {
  const config = { public: true, rateLimit: false };

  app.get('/healthz', { config, schema: { hide: true, response: { 200: healthzSchema } } }, () => ({
    status: 'ok' as const,
  }));

  app.get(
    '/readyz',
    { config, schema: { hide: true, response: { 200: readyzSchema, 503: readyzSchema } } },
    async (_request, reply) => {
      if (ctx.lifecycle.stopping) {
        return reply.code(503).send({ status: 'shutting down', checks: {} });
      }
      const { ready, checks } = await ctx.readiness.run();
      return reply.code(ready ? 200 : 503).send({ status: ready ? 'ready' : 'not ready', checks });
    },
  );
};
