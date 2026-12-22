import { type Meta, metaSchema } from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from './context.js';

// CONTRACTS §5.1. Public, so the login page can show the environment. No AI provider value appears here.
export const metaRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (app, { ctx }) => {
  const { env, bundles, ai } = ctx;
  const live = env.llm.transport === 'direct';
  const { digests, ...versions } = bundles.manifest;

  app.get(
    '/api/meta',
    { config: { public: true }, schema: { response: { 200: metaSchema } } },
    (): Meta => ({
      appEnv: env.appEnv,
      role: env.role,
      aiMode: live ? 'live' : 'simulated',
      reviewAutoRun: env.reviewAutoRun,
      // Discovery (core/llm/discovery.ts): false until every routed model is listed by the endpoint.
      routesVerified: live ? (ai.routesVerified() ?? false) : null,
      build: env.build,
      versions,
      digests,
    }),
  );
};
