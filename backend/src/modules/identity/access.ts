import { type Database, schema } from '@systemcraft/db';
import { AppError, type Person, type ProjectRole } from '@systemcraft/domain';
import { and, eq, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

// Per-project sharing (module 06 core subset): every project has one owner, who can add editors and
// viewers by email. Reading needs any role, changing the design needs owner or editor, and sharing needs
// the owner. A project the caller is not a member of answers 404, so its existence never leaks.

const { projects, projectMembers, users } = schema;

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

export type ProjectAction = 'read' | 'write' | 'manage';

const ALLOWED: Record<ProjectAction, readonly ProjectRole[]> = {
  read: ['owner', 'editor', 'viewer'],
  write: ['owner', 'editor'],
  manage: ['owner'],
};

/** Aliases for joining each project's owner next to the caller's own membership row. */
export const ownerMember = alias(projectMembers, 'owner_member');
export const ownerUser = alias(users, 'owner_user');
export const ownerMemberOn: SQL = and(
  eq(ownerMember.projectId, projects.id),
  eq(ownerMember.role, 'owner'),
)!;
export const ownerUserOn: SQL = eq(ownerUser.id, ownerMember.userId);
export const ownerColumns = {
  userId: ownerUser.id,
  firstName: ownerUser.firstName,
  lastName: ownerUser.lastName,
  email: ownerUser.email,
};

export interface ProjectAccess {
  project: typeof projects.$inferSelect;
  role: ProjectRole;
  owner: Person;
}

/** The project and the caller's role, or 404 for non-members and 403 when the role is not enough. */
export async function requireProject(
  db: Executor,
  projectId: string,
  userId: string,
  action: ProjectAction,
): Promise<ProjectAccess> {
  const [row] = await db
    .select({ project: projects, role: projectMembers.role, owner: ownerColumns })
    .from(projects)
    .innerJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
    )
    .innerJoin(ownerMember, ownerMemberOn)
    .innerJoin(ownerUser, ownerUserOn)
    .where(eq(projects.id, projectId));
  if (!row) {
    throw new AppError('E_NOT_FOUND', 'No such project.', { details: [{ field: 'projectId' }] });
  }
  const role = row.role as ProjectRole;
  if (!ALLOWED[action].includes(role)) {
    const need = action === 'manage' ? 'the owner' : 'an owner or editor';
    const you = role === 'editor' ? 'an editor' : 'a viewer';
    throw new AppError('E_FORBIDDEN_ROLE', `Only ${need} can do this; you are ${you}.`);
  }
  return { project: row.project, role, owner: row.owner };
}
