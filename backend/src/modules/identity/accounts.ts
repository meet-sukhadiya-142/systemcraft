import { type Database, schema } from '@systemcraft/db';
import {
  AppError,
  type Me,
  type Onboarding,
  type TourId,
  type TourStatus,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import { newId } from '#core/ids.js';
import { hashPassword } from './password.js';
import { JUDGE_EMAIL, JUDGE_PASSWORD_MARKER } from './sessions.js';

const { users } = schema;

type UserRow = typeof users.$inferSelect;

export const onboardingOf = (raw: unknown): Onboarding => {
  const tours = (raw as { tours?: Partial<Record<TourId, TourStatus>> } | null)?.tours ?? {};
  return { tours: { home: tours.home ?? 'not_started', editor: tours.editor ?? 'not_started' } };
};

export const meOf = (user: UserRow, expiresAt: Date): Me => ({
  user: {
    userId: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    createdAt: user.createdAt.toISOString(),
  },
  session: { expiresAt: expiresAt.toISOString() },
  onboarding: onboardingOf(user.onboarding),
});

export async function findUserByEmail(db: Database, email: string): Promise<UserRow | undefined> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  return row;
}

export async function findUser(db: Database, userId: string): Promise<UserRow> {
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  if (!row) throw new AppError('E_UNAUTHENTICATED', 'Sign in to continue.');
  return row;
}

export async function createUser(
  db: Database,
  input: { firstName: string; lastName: string; email: string; password: string },
): Promise<UserRow> {
  if (input.email === JUDGE_EMAIL) {
    throw new AppError('E_EMAIL_TAKEN', 'This address is reserved. Use your own email.', {
      details: [{ field: '/email' }],
    });
  }
  const passwordHash = await hashPassword(input.password);
  const [row] = await db
    .insert(users)
    .values({
      id: newId('usr'),
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash,
      lastLoginAt: new Date(),
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!row) {
    throw new AppError(
      'E_EMAIL_TAKEN',
      'An account with this email already exists. Sign in instead.',
      {
        details: [{ field: '/email' }],
      },
    );
  }
  return row;
}

/** The shared Judges guest account, created on first use; null if its address was ever taken by a person. */
export async function judgeUser(db: Database): Promise<UserRow | null> {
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
  const row = await findUserByEmail(db, JUDGE_EMAIL);
  return row?.passwordHash === JUDGE_PASSWORD_MARKER ? row : null;
}

export async function setTourStatus(
  db: Database,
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
