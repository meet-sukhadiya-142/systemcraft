import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { registerAccessCheck } from './access.js';
import { sessionRoutes } from './routes/session.js';

/** Identity (module 06; the core release ships the access-code stand-in). */
export async function identity(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await registerAccessCheck(app, ctx);
  await app.register(sessionRoutes, { ctx });
}
