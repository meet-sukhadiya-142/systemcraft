import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { catalogRoutes } from './routes.js';

/** Catalog and pricing (module 02): read-only routes over the verified bundles. */
export async function catalog(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await app.register(catalogRoutes, { ctx });
}
