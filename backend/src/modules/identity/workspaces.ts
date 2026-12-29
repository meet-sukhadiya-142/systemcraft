import { EventEmitter } from 'node:events';
import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type MemberWorkspace,
  type MembershipEvent,
  ROLE_RANK,
  type Role,
  type WorkspaceKind,
  type WorkspaceMember,
} from '@systemcraft/domain';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { roleOf } from './access.js';
import { audit } from './audit.js';
import { revokeSessionsIn } from './sessions.js';

// IAM-04: workspaces, memberships and roles. A workspace always keeps an owner; nobody grants a role above
// their own; admins never change owners; and a removal or role change ends the member's sessions in that
// workspace at once and tells live connections to close (IAM-FR-10).

const { memberships, sessions, users, workspaces } = schema;

/** Live connections (SSE now, the collaboration socket in module 16) listen for these. */
export const membershipEvents = new EventEmitter<{ membership: [MembershipEvent] }>();
membershipEvents.setMaxListeners(0);

export const personalWorkspaceName = (firstName: string) => `${firstName}'s workspace`;

const workspaceKind = (kind: string): WorkspaceKind => (kind === 'demo' ? 'demo' : 'standard');

export async function createWorkspace(
  tx: Executor,
  input: { name: string; kind?: WorkspaceKind; ownerId: string | null; isDefault?: boolean },
): Promise<typeof workspaces.$inferSelect> {
  const [row] = await tx
    .insert(workspaces)
    .values({
      id: newId('wsp'),
      name: input.name,
      kind: input.kind ?? 'standard',
      createdBy: input.ownerId,
      isDefault: input.isDefault ?? false,
    })
    .returning();
  if (input.ownerId) {
    await tx
      .insert(memberships)
      .values({ id: newId('mbr'), workspaceId: row!.id, userId: input.ownerId, role: 'owner' });
  }
  return row!;
}

/** The caller's workspaces with their role in each, in the order they joined them (their own first). */
export async function listMemberWorkspaces(
  tx: Executor,
  userId: string,
): Promise<MemberWorkspace[]> {
  const rows = await tx
    .select({ workspace: workspaces, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.userId, userId), eq(workspaces.status, 'active')))
    .orderBy(asc(memberships.createdAt), asc(workspaces.name), asc(workspaces.id));
  return rows.map(({ workspace, role }) => ({
    workspaceId: workspace.id,
    name: workspace.name,
    kind: workspaceKind(workspace.kind),
    createdAt: workspace.createdAt.toISOString(),
    isDefault: workspace.isDefault,
    role: roleOf(role),
  }));
}

/**
 * Where a sign-in lands: the workspace of the user's most recent session they are still a member of, else
 * the first of their workspaces; null when they belong to none.
 */
export async function landingWorkspace(tx: Executor, userId: string): Promise<string | null> {
  const [recent] = await tx
    .select({ workspaceId: sessions.workspaceId })
    .from(sessions)
    .innerJoin(
      memberships,
      and(eq(memberships.workspaceId, sessions.workspaceId), eq(memberships.userId, userId)),
    )
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, sessions.workspaceId), eq(workspaces.status, 'active')),
    )
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  if (recent) return recent.workspaceId;
  const [first] = await listMemberWorkspaces(tx, userId);
  return first?.workspaceId ?? null;
}

export async function setActiveWorkspace(
  tx: Executor,
  sessionId: string,
  workspaceId: string,
): Promise<void> {
  await tx
    .update(sessions)
    .set({ workspaceId })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

export async function listMembers(tx: Executor, workspaceId: string): Promise<WorkspaceMember[]> {
  const rows = await tx
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      role: memberships.role,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(
      sql`CASE ${memberships.role} WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END`,
      asc(memberships.createdAt),
      asc(users.id),
    );
  return rows.map((row) => ({
    ...row,
    role: roleOf(row.role),
    joinedAt: row.joinedAt.toISOString(),
  }));
}

/** Locks the workspace row, so two concurrent owner changes cannot both leave it without an owner. */
async function lockMembers(tx: Executor, workspaceId: string, targetUserId: string) {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for('update');
  const rows = await tx
    .select({ userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.workspaceId, workspaceId));
  const target = rows.find((row) => row.userId === targetUserId);
  if (!target) throw new AppError('E_NOT_FOUND', 'This person is not a member of the workspace.');
  return {
    targetRole: roleOf(target.role),
    owners: rows.filter((row) => row.role === 'owner').length,
  };
}

function checkChange(actorRole: Role, targetRole: Role, newRole: Role | null, self: boolean) {
  if (!self && targetRole === 'owner' && actorRole !== 'owner') {
    throw new AppError('E_FORBIDDEN_ROLE', 'Only an owner can change or remove an owner.');
  }
  if (newRole && ROLE_RANK[newRole] > ROLE_RANK[actorRole]) {
    throw new AppError('E_FORBIDDEN_ROLE', `You can't grant a role above your own (${actorRole}).`);
  }
}

const lastOwner = () =>
  new AppError(
    'E_LAST_OWNER',
    'A workspace needs at least one owner. Make someone else an owner first.',
  );

/** Changes a member's role (IAM-04). Returns the event to publish after the transaction commits. */
export async function changeRole(
  tx: Executor,
  ctx: RequestContext,
  actorRole: Role,
  workspaceId: string,
  targetUserId: string,
  role: Role,
): Promise<MembershipEvent | null> {
  const { targetRole, owners } = await lockMembers(tx, workspaceId, targetUserId);
  checkChange(actorRole, targetRole, role, targetUserId === ctx.actor.userId);
  if (targetRole === role) return null;
  if (targetRole === 'owner' && owners === 1) throw lastOwner();
  await tx
    .update(memberships)
    .set({ role })
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetUserId)));
  await revokeSessionsIn(tx, workspaceId, targetUserId);
  await audit(tx, {
    workspaceId,
    actorUserId: ctx.actor.userId,
    action: 'member.role_changed',
    targetType: 'user',
    targetId: targetUserId,
    details: { from: targetRole, to: role },
  });
  return { type: 'role_changed', workspaceId, userId: targetUserId, role };
}

/**
 * Removes a member, or lets a member leave. A removed member's sessions in the workspace end (IAM-FR-10); a
 * member who leaves stays signed in, and the caller moves their sessions out (`moveSessionsOut`, ACC-02).
 * Returns the event to publish after the commit.
 */
export async function removeMember(
  tx: Executor,
  ctx: RequestContext,
  actorRole: Role | null,
  workspaceId: string,
  targetUserId: string,
): Promise<MembershipEvent> {
  const { targetRole, owners } = await lockMembers(tx, workspaceId, targetUserId);
  const self = targetUserId === ctx.actor.userId;
  if (!self) {
    if (!actorRole || ROLE_RANK[actorRole] < ROLE_RANK.admin) {
      throw new AppError('E_FORBIDDEN_ROLE', 'Only an owner or admin can remove members.');
    }
    checkChange(actorRole, targetRole, null, false);
  }
  if (targetRole === 'owner' && owners === 1) throw lastOwner();
  await tx
    .delete(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetUserId)));
  if (!self) await revokeSessionsIn(tx, workspaceId, targetUserId);
  await audit(tx, {
    workspaceId,
    actorUserId: ctx.actor.userId,
    action: self ? 'member.left' : 'member.removed',
    targetType: 'user',
    targetId: targetUserId,
    details: { role: targetRole },
  });
  return { type: 'member_removed', workspaceId, userId: targetUserId, role: null };
}
