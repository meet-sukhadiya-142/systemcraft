import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { knowledgeRoutes } from './routes.js';
import type { Checks } from './service.js';

export { type CheckedVersion, type Checks, createChecks } from './service.js';

/** Knowledge and policy checks (module 10): approved cards, G4 coverage and stored G5 findings. */
export async function knowledge(
  app: FastifyInstance,
  ctx: ModuleContext,
  checks: Checks,
): Promise<void> {
  await app.register(knowledgeRoutes, { ctx, checks });
}
