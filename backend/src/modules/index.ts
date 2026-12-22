import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { identity } from './identity/index.js';

/**
 * The composition root: every feature module plugs in here, one line each, in request-pipeline order.
 * Identity comes first because its access check guards every later module's routes.
 */
export async function registerModules(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await identity(app, ctx);
}
