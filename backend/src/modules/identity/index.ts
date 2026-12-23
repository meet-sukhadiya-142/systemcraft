import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { authRoutes, judgeAccessOpen, signupNeedsAccessCode } from './routes/auth.js';
import { memberRoutes } from './routes/members.js';
import { registerSignInCheck } from './sessions.js';

export {
  type Executor,
  ownerColumns,
  ownerMember,
  ownerMemberOn,
  ownerUser,
  ownerUserOn,
  type ProjectAccess,
  type ProjectAction,
  requireProject,
} from './access.js';
export { judgeAccessOpen, signupNeedsAccessCode };

/** Identity (module 06 core subset): accounts, sessions, onboarding state and per-project sharing. */
export async function identity(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await registerSignInCheck(app, ctx);
  await app.register(authRoutes, { ctx });
  await app.register(memberRoutes, { ctx });
}
