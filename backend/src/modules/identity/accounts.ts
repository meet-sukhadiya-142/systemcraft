import { type Database, type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type Me,
  type MemberWorkspace,
  type Onboarding,
  type TourId,
  type TourStatus,
} from '@systemcraft/domain';
import { and, eq } from 'drizzle-orm';
import { newId } from '#core/ids.js';
import { hashPassword } from './password.js';
import { JUDGE_EMAIL, JUDGE_PASSWORD_MARKER } from './sessions.js';
import { createWorkspace, listMemberWorkspaces } from './workspaces.js';

const { memberships, users, workspaces } = schema;

type UserRow = typeof users.$inferSelect;

export const onboardingOf = (raw: unknown): Onboarding => {
  const tours = (raw as { tours?: Partial<Record<TourId, TourStatus>> } | null)?.tours ?? {};
  return { tours: { home: tours.home ?? 'not_started', editor: tours.editor ?? 'not_started' } };
};

/** `Me` (CONTRACTS §5.1): the account, the session, the tours and the workspaces with the active one. */
export async function meOf(
  tx: Executor,
  user: UserRow,
  session: { kind: 'user' | 'guest'; expiresAt: Date; workspaceId: string },
): Promise<Me> {
  const list: MemberWorkspace[] = await listMemberWorkspaces(tx, user.id);
  const active = list.find((w) => w.workspaceId === session.workspaceId);
  if (!active) throw new AppError('E_UNAUTHENTICATED', 'Sign in to continue.');
  return {
    user: {
      userId: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      createdAt: user.createdAt.toISOString(),
    },
    session: { kind: session.kind, expiresAt: session.expiresAt.toISOString() },
    onboarding: onboardingOf(user.onboarding),
    activeWorkspace: active,
    workspaces: list,
  };
}

export async function findUserByEmail(db: Executor, email: string): Promise<UserRow | undefined> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  return row;
}

export async function findUser(db: Executor, userId: string): Promise<UserRow> {
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  if (!row) throw new AppError('E_UNAUTHENTICATED', 'Sign in to continue.');
  return row;
}

/** The password hash is computed by the caller, outside the transaction (scrypt takes ~100 ms). */
export async function createUser(
  tx: Executor,
  input: { firstName: string; lastName: string; email: string; passwordHash: string },
): Promise<UserRow> {
  if (input.email === JUDGE_EMAIL) {
    throw new AppError('E_EMAIL_TAKEN', 'This address is reserved. Use your own email.', {
      details: [{ field: '/email' }],
    });
  }
  const [row] = await tx
    .insert(users)
    .values({
      id: newId('usr'),
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash: input.passwordHash,
      lastLoginAt: new Date(),
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!row) {
    throw new AppError(
      'E_EMAIL_TAKEN',
      'An account with this email already exists. Sign in instead.',
      { details: [{ field: '/email' }] },
    );
  }
  return row;
}

export { hashPassword };

/**
 * The shared Judges guest account and its demo workspace "Judges" (IAM-FR-13, deviation D2), created on first
 * use. Null when the account's address was ever taken by a person. The unique index on the demo kind keeps
 * one Judges workspace even when two first sign-ins race.
 */
export async function ensureJudges(
  db: Database,
): Promise<{ user: UserRow; workspaceId: string } | null> {
  await db
    .insert(users)
    .values({
      id: newId('usr'),
      email: JUDGE_EMAIL,
      firstName: 'Judges',
      lastName: 'Guest',
      passwordHash: JUDGE_PASSWORD_MARKER,
    })
    .onConflictDoNothing({ target: users.email });
  const user = await findUserByEmail(db, JUDGE_EMAIL);
  if (user?.passwordHash !== JUDGE_PASSWORD_MARKER) return null;
  await db
    .insert(workspaces)
    .values({ id: newId('wsp'), name: 'Judges', kind: 'demo', createdBy: null })
    .onConflictDoNothing();
  const [demo] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.kind, 'demo'));
  if (!demo) return null;
  await db
    .insert(memberships)
    .values({ id: newId('mbr'), workspaceId: demo.id, userId: user.id, role: 'editor' })
    .onConflictDoNothing({ target: [memberships.workspaceId, memberships.userId] });
  return { user, workspaceId: demo.id };
}

/** A personal workspace for an account that belongs to none (for example after leaving them all). */
export async function ensureLanding(tx: Executor, user: UserRow): Promise<string> {
  const [own] = await tx
    .select({ id: memberships.workspaceId })
    .from(memberships)
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, memberships.workspaceId), eq(workspaces.status, 'active')),
    )
    .where(eq(memberships.userId, user.id))
    .limit(1);
  if (own) return own.id;
  return (
    await createWorkspace(tx, {
      name: `${user.firstName}'s workspace`,
      ownerId: user.id,
      isDefault: true,
    })
  ).id;
}

export async function setTourStatus(
  db: Executor,
  userId: string,
  tour: TourId,
  status: TourStatus,
): Promise<UserRow> {
  const user = await findUser(db, userId);
  const onboarding = onboardingOf(user.onboarding);
  onboarding.tours[tour] = status;
  const [row] = await db.update(users).set({ onboarding }).where(eq(users.id, userId)).returning();
  return row!;
}
