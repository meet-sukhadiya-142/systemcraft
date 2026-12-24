import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { scenarioRoutes } from './routes.js';
import type { ScenarioService } from './service.js';

export { createScenarioService, type ScenarioService } from './service.js';

/** Scenarios and optimisation (module 12): stored scenario sets over the pure scenario functions. */
export async function scenarios(
  app: FastifyInstance,
  ctx: ModuleContext,
  service: ScenarioService,
): Promise<void> {
  await app.register(scenarioRoutes, { ctx, scenarios: service });
}
