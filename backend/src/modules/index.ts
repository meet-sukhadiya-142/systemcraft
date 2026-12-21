import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '../core/context.js';
import { catalogModule } from './catalog/index.js';
import { editorModule } from './editor/index.js';
import { engineModule } from './engine/index.js';
import { identityModule } from './identity/index.js';

// The server composition root (PLT-08): one registration line per module, in request-pipeline order. A new module adds
// its folder and exactly one line here; the kernel (backend/src/core) reaches modules only through this file.

/** Request-pipeline step 2, the access check, and the session cookie name the OpenAPI document declares. */
export { SESSION_COOKIE, registerAccess } from './identity/index.js';

export async function registerModules(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await app.register(identityModule, ctx);
  await app.register(catalogModule, ctx);
  await app.register(editorModule, ctx);
  await app.register(engineModule, ctx);
}
