import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from '../../core/context.js';
import { projectRoutes } from './routes/projects.js';
import { versionRoutes } from './routes/versions.js';

// Module 04 Canvas editor and projects, server side: projects (CONTRACTS §5.4) and versions, diff and head (§5.5),
// wired by PLT-05.

export { seedSampleProjects, type SeededSample } from './projects.js';

export const editorModule: FastifyPluginAsyncZod<ModuleContext> = async (app, ctx) => {
  await app.register(projectRoutes, { deps: ctx.deps });
  await app.register(versionRoutes, { deps: ctx.deps });
};
