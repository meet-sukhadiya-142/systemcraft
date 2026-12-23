import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { engineRoutes } from './routes.js';
import { createRunService, type RunService } from './service.js';

export { createRunService, ENGINE_TIMEOUT_MS, type Executor, type RunService } from './service.js';

/** Calculation engine (module 03): canonical runs on the compute pool, stored per (project, input hash). */
export async function engine(
  app: FastifyInstance,
  ctx: ModuleContext,
  runs: RunService = createRunService(ctx),
): Promise<void> {
  await app.register(engineRoutes, { ctx, runs });
}
