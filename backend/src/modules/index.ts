import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { catalog } from './catalog/index.js';
import { editor } from './editor/index.js';
import { createRunService, engine } from './engine/index.js';
import { identity } from './identity/index.js';

export { judgeAccessOpen, signupNeedsAccessCode } from './identity/index.js';

/**
 * The composition root: every feature module plugs in here, one line each, in request-pipeline order.
 * Identity comes first because its sign-in check guards every later module's routes.
 */
export async function registerModules(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await identity(app, ctx);
  await catalog(app, ctx);
  const runs = createRunService(ctx);
  await engine(app, ctx, runs);
  await editor(app, ctx, runs);
}
