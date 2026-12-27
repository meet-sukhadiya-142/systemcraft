import { type Executor, schema, type Tx, withTenant } from '@systemcraft/db';
import { AppError, type Person, type Role } from '@systemcraft/domain';
import { and, eq, isNull } from 'drizzle-orm';
import { type ModuleContext, type RequestContext, requireDb } from '#core/http/context.js';

// Module 06 §2.2, the second isolation layer: every project-scoped route resolves its project through
// requireProject, which loads it only inside the active workspace and checks the role table. A project of
// another workspace answers 404, never 403, so an ID reveals nothing (A§12.1). Row-level security (the
// third layer, migration 0002) stops anything this layer misses, so every call runs inside withTenant.

const { memberships, projects, users, workspaces } = schema;

/** CONTRACTS §11.1 `ProjectAction`. */
export type ProjectAction = 'read' | 'write' | 'run_job' | 'apply' | 'manage';

/** The role table of module 06 §2.2. The judges' guest account is an editor in the Judges workspace. */
const PROJECT_ROLES: Record<ProjectAction, readonly Role[]> = {
  read: ['owner', 'admin', 'editor', 'viewer'],
  write: ['owner', 'admin', 'editor'],
  run_job: ['owner', 'admin', 'editor'],
  apply: ['owner', 'admin', 'editor'],
  manage: ['owner', 'admin'],
};

export type WorkspaceAction =
  'read' | 'manage_members' | 'rename' | 'audit' | 'settings' | 'delete';

/** Renaming is owner and admin (CONTRACTS §11.2, which wins over the guide's owner-only line; P-06-01). */
const WORKSPACE_ROLES: Record<WorkspaceAction, readonly Role[]> = {
  read: ['owner', 'admin', 'editor', 'viewer'],
  manage_members: ['owner', 'admin'],
  rename: ['owner', 'admin'],
  audit: ['owner', 'admin'],
  settings: ['owner', 'admin'],
  /** ADM-04 (D-51): only an owner deletes a workspace. */
  delete: ['owner'],
};

export const canOnProject = (role: Role, action: ProjectAction) =>
  PROJECT_ROLES[action].includes(role);

/** Deleting a project: a workspace owner or admin, or the editor who created it. */
export const canDeleteProject = (role: Role, createdBy: string | null, userId: string) =>
  role === 'owner' || role === 'admin' || (role === 'editor' && createdBy === userId);

const article = (role: Role) => (role === 'owner' || role === 'admin' ? 'an' : 'a');

function roleError(role: Role, allowed: readonly Role[]): AppError {
  const need =
    allowed.length === 1
      ? 'an owner'
      : allowed.length === 2
        ? 'an owner or admin'
        : 'an owner, admin or editor';
  return new AppError(
    'E_FORBIDDEN_ROLE',
    `Only ${need} can do this; you are ${article(role)} ${role}.`,
  );
}

/** A transaction runner bound to one workspace (row-level security reads `app.workspace_id`). */
export type TenantDb = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

export function tenantDb(module: ModuleContext, ctx: RequestContext): TenantDb {
  const db = requireDb(module);
  return (fn) => withTenant(db, ctx.workspace.id, fn);
}

export const creatorColumns = {
  userId: users.id,
  firstName: users.firstName,
  lastName: users.lastName,
  email: users.email,
};

export interface ProjectAccess {
  project: typeof projects.$inferSelect;
  role: Role;
  createdBy: Person | null;
}

/** The project in the active workspace and the caller's role; 404 elsewhere, 403 when the role is too low. */
export async function requireProject(
  tx: Executor,
  ctx: RequestContext,
  projectId: string,
  action: ProjectAction,
  options: { includeDeleted?: boolean } = {},
): Promise<ProjectAccess> {
  const [row] = await tx
    .select({ project: projects, creator: creatorColumns })
    .from(projects)
    .leftJoin(users, eq(users.id, projects.createdBy))
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.workspaceId, ctx.workspace.id),
        // A deleted project answers 404 like one that never existed, except to its own restore.
        options.includeDeleted ? undefined : isNull(projects.deletedAt),
      ),
    );
  if (!row) {
    throw new AppError('E_NOT_FOUND', 'No such project.', { details: [{ field: 'projectId' }] });
  }
  if (!canOnProject(ctx.workspace.role, action)) {
    throw roleError(ctx.workspace.role, PROJECT_ROLES[action]);
  }
  return { project: row.project, role: ctx.workspace.role, createdBy: row.creator };
}

export interface WorkspaceAccess {
  workspace: typeof workspaces.$inferSelect;
  role: Role;
}

/**
 * A workspace the caller is a member of, with their role there; any other ID answers 404. A workspace route
 * may name any workspace the caller belongs to, not only the active one (the settings page lists them all).
 */
export async function requireWorkspace(
  tx: Executor,
  ctx: RequestContext,
  workspaceId: string,
  action: WorkspaceAction,
): Promise<WorkspaceAccess> {
  const [row] = await tx
    .select({ workspace: workspaces, role: memberships.role })
    .from(workspaces)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, ctx.actor.userId)),
    )
    // A workspace being deleted (D-51) is gone for everyone at once.
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.status, 'active')));
  if (!row) throw new AppError('E_NOT_FOUND', 'No such workspace.');
  const role = roleOf(row.role);
  if (!WORKSPACE_ROLES[action].includes(role)) throw roleError(role, WORKSPACE_ROLES[action]);
  if (ctx.actor.kind === 'guest' && action !== 'read') {
    throw new AppError('E_FORBIDDEN_ROLE', 'Judge access cannot change the workspace.');
  }
  return { workspace: row.workspace, role };
}

/**
 * IAM-FR-17: the other workspace of the caller's that holds this project, so the app can offer to switch.
 * Each workspace is searched under its own tenant context; non-members learn nothing.
 */
export async function projectElsewhere(
  module: ModuleContext,
  ctx: RequestContext,
  projectId: string,
): Promise<{ workspaceId: string; workspaceName: string } | null> {
  const db = requireDb(module);
  const others = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.userId, ctx.actor.userId), eq(workspaces.status, 'active')));
  for (const other of others) {
    if (other.id === ctx.workspace.id) continue;
    const found = await withTenant(db, other.id, (tx) =>
      tx
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.workspaceId, other.id),
            isNull(projects.deletedAt),
          ),
        ),
    );
    if (found.length) return { workspaceId: other.id, workspaceName: other.name };
  }
  return null;
}

const ROLE_VALUES: readonly string[] = ['owner', 'admin', 'editor', 'viewer'];

/** A stored role (the check constraint guarantees one of the four). */
export function roleOf(value: string): Role {
  if (!ROLE_VALUES.includes(value)) throw new AppError('E_INTERNAL', 'Unknown role.');
  return value as Role;
}
