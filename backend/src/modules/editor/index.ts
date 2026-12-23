import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import type { RunService } from '#modules/engine/index.js';
import { editorRoutes } from './routes.js';
import { createVersionService } from './service.js';

/** Canvas editor and projects (module 04): projects, versions and the head pointer. */
export async function editor(
  app: FastifyInstance,
  ctx: ModuleContext,
  runs: RunService,
): Promise<void> {
  await app.register(editorRoutes, { ctx, versions: createVersionService(runs) });
}
