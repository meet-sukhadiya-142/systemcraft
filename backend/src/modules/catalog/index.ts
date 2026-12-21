import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from '../../core/context.js';
import { catalogRoutes } from './routes/catalog.js';

// Module 02 Component catalog and pricing: the catalog, pricing, reference and preview-bundle routes (CONTRACTS §5.3),
// wired by PLT-05 over the bundles the kernel verified at startup (the labelled stub catalog until CAT-01).

export const catalogModule: FastifyPluginAsyncZod<ModuleContext> = async (app, ctx) => {
  await app.register(catalogRoutes, { bundles: ctx.deps.bundles });
};
