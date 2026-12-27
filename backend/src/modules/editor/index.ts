import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { editorRoutes } from './routes.js';
import type { VersionService } from './service.js';

export { requirementAt, requirementOf } from './routes.js';
export { genericDesign } from './samples.js';
export {
  createVersionService,
  type Evaluated,
  type VersionChecks,
  type VersionService,
} from './service.js';

/** Canvas editor and projects (module 04): projects, versions and the head pointer. */
export async function editor(
  app: FastifyInstance,
  ctx: ModuleContext,
  versions: VersionService,
): Promise<void> {
  await app.register(editorRoutes, { ctx, versions });
}
