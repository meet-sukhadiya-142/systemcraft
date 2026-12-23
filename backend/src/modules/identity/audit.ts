import { createHash } from 'node:crypto';
import { type Executor, schema } from '@systemcraft/db';
import { AppError, type AuditEvent } from '@systemcraft/domain';
import { and, desc, eq, sql } from 'drizzle-orm';
import { newId } from '#core/ids.js';

// IAM-FR-16: the audit trail. Writers call `audit()` inside the transaction of the change they record, so a
// rolled-back change leaves no event. Emails are stored only as a SHA-256 prefix (IAM-NFR-06).

const { auditEvents, users } = schema;

export interface AuditInput {
  /** Null for platform rows, such as a failed sign-in. */
  workspaceId: string | null;
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(tx: Executor, event: AuditInput): Promise<void> {
  await tx.insert(auditEvents).values({
    id: newId('aud'),
    workspaceId: event.workspaceId,
    actorUserId: event.actorUserId,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId ?? null,
    details: event.details ?? {},
  });
}

/** An email as it may appear in logs and audit rows: the first 12 hex digits of its SHA-256. */
export const emailHash = (email: string) =>
  createHash('sha256').update(email).digest('hex').slice(0, 12);

const encodeCursor = (at: Date, id: string) =>
  Buffer.from(JSON.stringify([at.toISOString(), id])).toString('base64url');

function decodeCursor(cursor: string): { at: Date; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    const at = new Date(String(iso));
    if (typeof id !== 'string' || Number.isNaN(at.getTime())) throw new Error('bad cursor');
    return { at, id };
  } catch {
    throw new AppError('E_BAD_REQUEST', 'The cursor is malformed.', {
      details: [{ field: 'cursor' }],
    });
  }
}

/** IAM-09: one workspace's events, newest first, paged by a keyset cursor. */
export async function listAudit(
  tx: Executor,
  workspaceId: string,
  page: { cursor?: string; limit: number },
): Promise<{ events: AuditEvent[]; next: string | null }> {
  const after = page.cursor ? decodeCursor(page.cursor) : undefined;
  const rows = await tx
    .select({ event: auditEvents, firstName: users.firstName, lastName: users.lastName })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorUserId))
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        after
          ? sql`(${auditEvents.createdAt}, ${auditEvents.id}) < (${after.at.toISOString()}::timestamptz, ${after.id})`
          : undefined,
      ),
    )
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
    .limit(page.limit + 1);
  const events = rows.slice(0, page.limit).map(({ event, firstName, lastName }) => ({
    auditId: event.id,
    workspaceId: event.workspaceId,
    actorUserId: event.actorUserId,
    actorName: firstName === null ? null : `${firstName} ${lastName ?? ''}`.trim(),
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId,
    details: (event.details ?? {}) as Record<string, unknown>,
    at: event.createdAt.toISOString(),
  }));
  const last = rows.length > page.limit ? rows[page.limit - 1]?.event : undefined;
  return { events, next: last ? encodeCursor(last.createdAt, last.id) : null };
}
