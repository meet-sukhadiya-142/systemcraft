import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { authRoutes, judgeAccessOpen, signupGate } from './routes/auth.js';
import { workspaceRoutes } from './routes/workspaces.js';
import { registerSignInCheck } from './sessions.js';

export {
  canDeleteProject,
  canOnProject,
  creatorColumns,
  type ProjectAccess,
  type ProjectAction,
  projectElsewhere,
  requireProject,
  requireWorkspace,
  roleOf,
  type TenantDb,
  tenantDb,
  type WorkspaceAccess,
  type WorkspaceAction,
} from './access.js';
export { audit, type AuditInput } from './audit.js';
export { membershipEvents } from './workspaces.js';
export { DELETED_WORKSPACE_DAYS, workspaceEvents } from './delete-workspace.js';
export { judgeAccessOpen, signupGate };

/**
 * Accounts, workspaces and access (module 06): sessions with an active workspace, the request context every
 * route reads, workspaces, memberships and roles, invitations, the audit trail and the judges' guest path.
 */
export async function identity(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await registerSignInCheck(app, ctx);
  await app.register(authRoutes, { ctx });
  await app.register(workspaceRoutes, { ctx });
}
