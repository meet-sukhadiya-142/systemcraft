import {
  AI_EFFORTS,
  aiCheckSchema,
  type AiCheck,
  type Meta,
  metaSchema,
} from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { judgeAccessOpen, signupGate } from '#modules/index.js';
import type { ModuleContext } from './context.js';

// CONTRACTS §5.1. Public, so the sign-in and sign-up pages can show the environment and the sign-up gate. No AI provider value appears here.
export const metaRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (app, { ctx }) => {
  const { env, bundles, ai } = ctx;
  const live = env.llm.transport === 'direct';
  const { digests, ...versions } = bundles.manifest;

  app.get(
    '/api/meta',
    { config: { public: true }, schema: { response: { 200: metaSchema } } },
    async (): Promise<Meta> => {
      const settings = await ctx.settings.platform();
      return {
        appEnv: env.appEnv,
        role: env.role,
        aiMode: live ? 'live' : 'simulated',
        reviewAutoRun: env.reviewAutoRun,
        // Discovery (core/llm/discovery.ts): false until every routed model is listed by the endpoint.
        routesVerified: live ? (ai.routesVerified() ?? false) : null,
        // Simulated mode offers every effort; live offers the ones discovery verified ([] until then).
        aiEfforts: live ? (ai.efforts() ?? []) : [...AI_EFFORTS],
        build: env.build,
        versions,
        digests,
        signup: await signupGate(ctx),
        judgeAccess: judgeAccessOpen(ctx),
        editor: {
          autosaveIdleMs: settings['editor.autosaveIdleMs'],
          recentProjects: settings['editor.recentProjects'],
          typingDebounceMs: settings['preview.typingDebounceMs'],
        },
      };
    },
  );

  // A signed-in user may test the AI connection: it lists models (free), shows no endpoint or key.
  app.post(
    '/api/ai/check',
    { schema: { response: { 200: aiCheckSchema } } },
    async (): Promise<AiCheck> => ai.check(),
  );
};
