import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { scenarioRoutes } from './routes.js';
import type { SearchService } from './search.js';
import { searchRoutes } from './search-routes.js';
import type { ScenarioService } from './service.js';

export { searchPipelines } from './pipelines.js';
export { createSearchService, type SearchJob, type SearchService } from './search.js';
export { createScenarioService, type ScenarioService } from './service.js';

/** Scenarios and optimisation (module 12): stored scenario sets and search records over pure functions. */
export async function scenarios(
  app: FastifyInstance,
  ctx: ModuleContext,
  services: { scenarios: ScenarioService; search: SearchService },
): Promise<void> {
  await app.register(scenarioRoutes, { ctx, scenarios: services.scenarios });
  await app.register(searchRoutes, { ctx, search: services.search });
}
