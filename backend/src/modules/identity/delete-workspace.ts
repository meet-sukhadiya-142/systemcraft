import { EventEmitter } from 'node:events';
import { type Executor, schema } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { requireWorkspace } from './access.js';
import { ensureLanding, findUser } from './accounts.js';
import { audit } from './audit.js';
import { landingWorkspace, setActiveWorkspace } from './workspaces.js';

// ADM-04 (D-51): an owner deletes a workspace. It is hidden from every member at once (status `deleting`); its
// projects, versions, runs and jobs stay in the database until the purge after the grace period (not built
// yet), but no route can reach them. Sessions in it move to another of the member's workspaces, or to a new
// personal one, so nobody is signed out or left without a workspace. The sign-up (default) workspace and the
// Judges workspace cannot be deleted.

const { invitations, memberships, providerCredentials, sessions, workspaces } = schema;

/** `retention.deletedWorkspaceDays` default (ADM-04). */
export const DELETED_WORKSPACE_DAYS = 30;

/** Other modules react after the delete commits: the job runner cancels the workspace's jobs. */
export const workspaceEvents = new EventEmitter<{ deleted: [{ workspaceId: string }] }>();
workspaceEvents.setMaxListeners(0);

/**
 * Moves the live sessions in a workspace (only `userId`'s when given) to another workspace of their user, or
 * to a new personal one. Call it once the workspace is no longer active, or the user no longer a member, so
 * landingWorkspace skips it. Used by workspace deletion and by leaving a workspace (ACC-02).
 */
export async function moveSessionsOut(
  tx: Executor,
  workspaceId: string,
  userId?: string,
): Promise<void> {
  const open = await tx
    .select({ id: sessions.id, userId: sessions.userId })
    .from(sessions)
    .where(
      and(
        eq(sessions.workspaceId, workspaceId),
        isNull(sessions.revokedAt),
        userId ? eq(sessions.userId, userId) : undefined,
      ),
    );
  for (const session of open) {
    const target =
      (await landingWorkspace(tx, session.userId)) ??
      (await ensureLanding(tx, await findUser(tx, session.userId)));
    await setActiveWorkspace(tx, session.id, target);
  }
}

export interface DeletedWorkspace {
  purgeAfter: Date;
  /** Every member, so their live streams can be told they lost the workspace. */
  memberIds: string[];
}

/**
 * Inside a transaction bound to the workspace (`withTenant`), so its provider keys are visible to destroy.
 * Locks the row, checks the owner, the typed name and the protected kinds, then hides the workspace.
 */
export async function deleteWorkspace(
  tx: Executor,
  ctx: RequestContext,
  workspaceId: string,
  confirmName: string,
): Promise<DeletedWorkspace> {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for('update');
  const { workspace } = await requireWorkspace(tx, ctx, workspaceId, 'delete');
  if (workspace.kind === 'demo') {
    throw new AppError('E_FORBIDDEN_ROLE', 'The Judges workspace cannot be deleted.');
  }
  if (workspace.isDefault) {
    throw new AppError(
      'E_DEFAULT_WORKSPACE',
      'This is your default workspace, created when you signed up; it cannot be deleted.',
    );
  }
  if (confirmName.trim() !== workspace.name) {
    throw new AppError('E_VALIDATION', 'Type the workspace name exactly to confirm.', {
      details: [{ field: '/confirmName' }],
    });
  }

  const now = new Date();
  const purgeAfter = new Date(now.getTime() + DELETED_WORKSPACE_DAYS * 24 * 60 * 60 * 1000);
  await tx
    .update(workspaces)
    .set({
      status: 'deleting',
      statusReason: 'deleted by an owner',
      statusChangedAt: now,
      purgeAfter,
    })
    .where(eq(workspaces.id, workspaceId));

  // Pending invitation links stop working.
  await tx
    .update(invitations)
    .set({ revokedAt: now })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        isNull(invitations.revokedAt),
        isNull(invitations.acceptedAt),
      ),
    );
  // Its AI provider keys are destroyed, not kept for the grace period (D-50).
  await tx.delete(providerCredentials).where(eq(providerCredentials.workspaceId, workspaceId));

  // Every live session in it moves to another workspace of its user (the workspace is no longer active, so
  // landingWorkspace skips it), or to a new personal workspace for someone who had no other.
  await moveSessionsOut(tx, workspaceId);

  const members = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(eq(memberships.workspaceId, workspaceId));
  await audit(tx, {
    workspaceId,
    actorUserId: ctx.actor.userId,
    action: 'workspace.deleted',
    targetType: 'workspace',
    targetId: workspaceId,
    details: { name: workspace.name, purgeAfter: purgeAfter.toISOString() },
  });
  return { purgeAfter, memberIds: members.map((m) => m.userId) };
}
