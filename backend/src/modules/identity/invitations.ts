import { createHash, randomBytes } from 'node:crypto';
import { type Database, type Executor, schema, withTenant } from '@systemcraft/db';
import {
  AppError,
  INVITATION_TOKEN_PATTERN,
  type Invitation,
  type InvitationPreview,
  ROLE_RANK,
  type Role,
} from '@systemcraft/domain';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { roleOf } from './access.js';
import { audit } from './audit.js';

// IAM-05: invitation links. The token is 32 random bytes in the link; only its SHA-256 is stored, it is
// returned once (by the creation route) and never logged (IAM-NFR-07). A link is single use and expires
// after at most 7 days; anything unusable answers the same 404 E_INVITE_INVALID.

const { invitations, memberships, projects, users, workspaces } = schema;

export const newInvitationToken = () => randomBytes(32).toString('base64url');
export const INVITATION_TOKEN_OK = (token: string) => INVITATION_TOKEN_PATTERN.test(token);
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

const DAY_MS = 24 * 60 * 60 * 1000;

type InvitationRow = typeof invitations.$inferSelect;

export const invalidInvitation = () =>
  new AppError(
    'E_INVITE_INVALID',
    'This invitation link is not valid any more. Ask for a new one.',
  );

function statusOf(row: InvitationRow, now = Date.now()): Invitation['status'] {
  if (row.revokedAt) return 'revoked';
  if (row.acceptedAt) return 'accepted';
  if (row.expiresAt.getTime() <= now) return 'expired';
  return 'pending';
}

export const invitationOf = (row: InvitationRow): Invitation => ({
  invitationId: row.id,
  workspaceId: row.workspaceId,
  role: roleOf(row.role),
  email: row.email,
  projectId: row.projectId,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  acceptedAt: row.acceptedAt?.toISOString() ?? null,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  status: statusOf(row),
});

/**
 * Creates a link into the workspace. Runs inside the workspace's tenant transaction, so a named project
 * resolves only when it belongs to that workspace.
 */
export async function createInvitation(
  tx: Executor,
  ctx: RequestContext,
  inviter: { workspaceId: string; role: Role },
  input: { role: Role; email?: string; projectId?: string; expiresInDays: number },
): Promise<{ invitation: Invitation; token: string }> {
  if (ROLE_RANK[input.role] > ROLE_RANK[inviter.role]) {
    throw new AppError(
      'E_FORBIDDEN_ROLE',
      `You can't invite someone with a role above your own (${inviter.role}).`,
      { details: [{ field: '/role' }] },
    );
  }
  if (input.projectId) {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, input.projectId),
          eq(projects.workspaceId, inviter.workspaceId),
          isNull(projects.deletedAt),
        ),
      );
    if (!project) {
      throw new AppError('E_NOT_FOUND', 'No such project in this workspace.', {
        details: [{ field: '/projectId' }],
      });
    }
  }
  const token = newInvitationToken();
  const [row] = await tx
    .insert(invitations)
    .values({
      id: newId('inv'),
      workspaceId: inviter.workspaceId,
      role: input.role,
      tokenHash: tokenHash(token),
      email: input.email ?? null,
      projectId: input.projectId ?? null,
      createdBy: ctx.actor.userId,
      expiresAt: new Date(Date.now() + input.expiresInDays * DAY_MS),
    })
    .returning();
  await audit(tx, {
    workspaceId: inviter.workspaceId,
    actorUserId: ctx.actor.userId,
    action: 'invitation.created',
    targetType: 'invitation',
    targetId: row!.id,
    details: {
      role: input.role,
      project: input.projectId ?? null,
      emailLocked: Boolean(input.email),
    },
  });
  return { invitation: invitationOf(row!), token };
}

export async function listInvitations(tx: Executor, workspaceId: string): Promise<Invitation[]> {
  const rows = await tx
    .select()
    .from(invitations)
    .where(eq(invitations.workspaceId, workspaceId))
    .orderBy(desc(invitations.createdAt), desc(invitations.id))
    .limit(200);
  return rows.map(invitationOf);
}

export async function revokeInvitation(
  tx: Executor,
  ctx: RequestContext,
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  const [row] = await tx
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.id, invitationId),
        eq(invitations.workspaceId, workspaceId),
        isNull(invitations.revokedAt),
        isNull(invitations.acceptedAt),
      ),
    )
    .returning({ id: invitations.id });
  if (!row) throw new AppError('E_NOT_FOUND', 'No pending invitation with this ID.');
  await audit(tx, {
    workspaceId,
    actorUserId: ctx.actor.userId,
    action: 'invitation.revoked',
    targetType: 'invitation',
    targetId: invitationId,
  });
}

/**
 * The invitation behind a token if it can still be used: not revoked, not expired, and not accepted by
 * someone else (`userId` accepting again is idempotent). Locks the row when `forUpdate`.
 */
export async function usableInvitation(
  tx: Executor,
  token: string,
  options: { userId?: string; forUpdate?: boolean } = {},
): Promise<InvitationRow> {
  const query = tx
    .select()
    .from(invitations)
    .where(eq(invitations.tokenHash, tokenHash(token)));
  const [row] = options.forUpdate ? await query.for('update') : await query;
  const reusable = row?.acceptedBy && options.userId && row.acceptedBy === options.userId;
  if (!row || row.revokedAt || row.expiresAt.getTime() <= Date.now()) throw invalidInvitation();
  if (row.acceptedAt && !reusable) throw invalidInvitation();
  return row;
}

/** What `/invite/:token` shows before sign-in; the project name is read under the invitation's workspace. */
export async function previewInvitation(db: Database, token: string): Promise<InvitationPreview> {
  const row = await usableInvitation(db, token);
  const [meta] = await db
    .select({
      workspaceName: workspaces.name,
      inviterFirst: users.firstName,
      inviterLast: users.lastName,
    })
    .from(workspaces)
    .innerJoin(users, eq(users.id, row.createdBy))
    .where(eq(workspaces.id, row.workspaceId));
  if (!meta) throw invalidInvitation();
  const projectName = row.projectId
    ? await withTenant(db, row.workspaceId, async (tx) => {
        const [project] = await tx
          .select({ name: projects.name })
          .from(projects)
          .where(and(eq(projects.id, row.projectId!), isNull(projects.deletedAt)));
        return project?.name ?? null;
      })
    : null;
  return {
    workspaceId: row.workspaceId,
    workspaceName: meta.workspaceName,
    inviterName: `${meta.inviterFirst} ${meta.inviterLast}`.trim(),
    role: roleOf(row.role),
    expiresAt: row.expiresAt.toISOString(),
    projectName,
    projectId: projectName === null ? null : row.projectId,
    email: row.email,
  };
}

/**
 * The invitation's project if it still exists (not deleted). Read under the invitation's workspace, which the
 * user has just joined, so this transaction's tenant becomes that workspace (row-level security, IAM-06).
 */
async function liveProjectId(tx: Executor, row: InvitationRow): Promise<string | null> {
  if (!row.projectId) return null;
  await tx.execute(sql`SELECT set_config('app.workspace_id', ${row.workspaceId}, true)`);
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.id, row.projectId),
        eq(projects.workspaceId, row.workspaceId),
        isNull(projects.deletedAt),
      ),
    );
  return project?.id ?? null;
}

/**
 * Joins the user to the invitation's workspace. An invitation that names an email only works for that
 * account. Someone already a member keeps their role and the link stays unused for its real invitee
 * (ACC-01); accepting twice is idempotent. A project deleted since the link was made is not returned (ACC-04).
 */
export async function acceptInvitation(
  tx: Executor,
  user: { userId: string; email: string },
  token: string,
): Promise<{ workspaceId: string; projectId: string | null }> {
  const row = await usableInvitation(tx, token, { userId: user.userId, forUpdate: true });
  if (row.email && row.email !== user.email) {
    throw new AppError(
      'E_INVITE_INVALID',
      'This invitation is for another email address. Sign in with that account.',
    );
  }
  const joined = await tx
    .insert(memberships)
    .values({ id: newId('mbr'), workspaceId: row.workspaceId, userId: user.userId, role: row.role })
    .onConflictDoNothing({ target: [memberships.workspaceId, memberships.userId] })
    .returning({ id: memberships.id });
  if (joined.length > 0 && !row.acceptedAt) {
    await tx
      .update(invitations)
      .set({ acceptedBy: user.userId, acceptedAt: new Date() })
      .where(eq(invitations.id, row.id));
    await audit(tx, {
      workspaceId: row.workspaceId,
      actorUserId: user.userId,
      action: 'invitation.accepted',
      targetType: 'invitation',
      targetId: row.id,
      details: { role: row.role },
    });
  }
  return { workspaceId: row.workspaceId, projectId: await liveProjectId(tx, row) };
}
