import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from '../../core/context.js';
import { engineRoutes } from './routes/engine.js';

// Module 03 Calculation engine, server side: explicit runs, stored runs and derivations (CONTRACTS §5.6), and the
// canonical run cache by (project, input hash) that saves use. Wired by PLT-05; the engine itself is the stand-in of
// core/compute/engine.ts until ENG-03.

export {
  assertSnapshotLoaded,
  fillRunCache,
  findRun,
  resolveRun,
  storeRun,
  type Resolution,
  type RunRow,
} from './runs.js';

export const engineModule: FastifyPluginAsyncZod<ModuleContext> = async (app, ctx) => {
  await app.register(engineRoutes, { deps: ctx.deps });
};
