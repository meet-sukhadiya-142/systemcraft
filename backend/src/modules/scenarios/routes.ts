import {
  AppError,
  compareScenarioRequestSchema,
  idSchema,
  scalingScenarioRequestSchema,
  type ScenarioRequest,
  scenarioSetSchema,
  surgeScenarioRequestSchema,
  swapScenarioRequestSchema,
} from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, type RequestContext } from '#core/http/context.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { ScenarioService } from './service.js';

// CONTRACTS §5.7: synchronous, deterministic, no LLM. Each POST stores one complete scenario set.

export const scenarioRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  scenarios: ScenarioService;
}> = async (app, { ctx, scenarios }) => {
  const tags = ['scenarios'];

  const run = async (c: RequestContext, projectId: string, request: ScenarioRequest) => {
    const tenant = tenantDb(ctx, c);
    await tenant((tx) => requireProject(tx, c, projectId, 'write'));
    return scenarios.run(tenant, projectId, request);
  };

  app.post(
    '/api/scenarios/surge',
    { schema: { tags, body: surgeScenarioRequestSchema, response: { 201: scenarioSetSchema } } },
    async (request, reply) => {
      const { projectId, basis, ...spec } = request.body;
      const set = await run(ctxOf(request), projectId, { kind: 'surge', basis, spec });
      return reply.code(201).send(set);
    },
  );

  app.post(
    '/api/scenarios/scaling',
    { schema: { tags, body: scalingScenarioRequestSchema, response: { 201: scenarioSetSchema } } },
    async (request, reply) => {
      const { projectId, ...rest } = request.body;
      return reply
        .code(201)
        .send(await run(ctxOf(request), projectId, { kind: 'scaling', ...rest }));
    },
  );

  app.post(
    '/api/scenarios/swap',
    { schema: { tags, body: swapScenarioRequestSchema, response: { 201: scenarioSetSchema } } },
    async (request, reply) => {
      const { projectId, ...rest } = request.body;
      return reply.code(201).send(await run(ctxOf(request), projectId, { kind: 'swap', ...rest }));
    },
  );

  app.post(
    '/api/scenarios/compare',
    { schema: { tags, body: compareScenarioRequestSchema, response: { 201: scenarioSetSchema } } },
    async (request, reply) => {
      const { projectId, ...rest } = request.body;
      return reply
        .code(201)
        .send(await run(ctxOf(request), projectId, { kind: 'compare', ...rest }));
    },
  );

  app.get(
    '/api/scenarios/:id',
    {
      schema: {
        tags,
        params: z.strictObject({ id: idSchema('scn') }),
        response: { 200: scenarioSetSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const set = await scenarios.get(tx, request.params.id);
        await requireProject(tx, c, set.projectId, 'read').catch((error: unknown) => {
          throw error instanceof AppError && error.code === 'E_NOT_FOUND'
            ? new AppError('E_NOT_FOUND', 'No such scenario set.')
            : error;
        });
        return set;
      });
    },
  );
};
