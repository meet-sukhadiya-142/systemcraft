import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ModuleContext } from '../../core/context.js';
import { sessionRoutes } from './routes/session.js';

// Module 06 Accounts, workspaces and access. PLT-05 builds the first version: the access-code session (CONTRACTS §5.1),
// the access hook of request-pipeline step 2 and the project scope checks every project route uses. Module 06 takes it
// over (IAM-02 maps sessions to workspaces, IAM-03 replaces the team code with accounts).

export {
  SESSION_COOKIE,
  readableScopes,
  registerAccess,
  requireAccess,
  type Access,
} from './access.js';
export {
  findReadableProject,
  findWritableProject,
  headOf,
  projectNotFound,
  projectOf,
  type ProjectRow,
} from './project-access.js';

export const identityModule: FastifyPluginAsyncZod<ModuleContext> = async (app, ctx) => {
  await app.register(sessionRoutes, {
    config: ctx.config,
    loginLimiter: ctx.loginLimiter,
    now: ctx.now,
  });
};
