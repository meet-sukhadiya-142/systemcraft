import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import { type Executor, schema } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ModuleContext, RequestContext } from '#core/http/context.js';
import { isApiRequest } from '#core/http/paths.js';
import { newId } from '#core/ids.js';
import { roleOf } from './access.js';

// Sessions (module 06 §2.3): a `sessions` row per sign-in holding the user, the active workspace, the expiry
// and the revocation, and an HttpOnly cookie that carries only the session ID, sealed with AES-256-GCM under
// SESSION_SECRET. Every request reads the row, so sign-out, removal and role changes apply at once
// (IAM-NFR-05); the seal stops a guessed or tampered ID from reaching the database at all.

const { memberships, sessions, workspaces } = schema;

export const SESSION_COOKIE = 'sc_session';
/** The longest `auth.sessionHours` allows; the row's own expiry is what decides. */
export const SESSION_MAX_MS = 24 * 60 * 60 * 1000;

/**
 * The shared Judges guest account (IAM-FR-13, deviation D2). Its password hash is a marker no password can
 * match, so only the judge access code signs in to it; sign-up refuses its address.
 */
export const JUDGE_EMAIL = 'judges@guest.systemcraft.invalid';
export const JUDGE_PASSWORD_MARKER = 'guest$judge';

export interface CookieClaims {
  sid: string;
  issuedAt: number;
}

export function sealSession(claims: CookieClaims, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(claims), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The claims, or null when the value is forged, corrupted, from another key or too old. */
export function openSession(value: string, key: Buffer, now = Date.now()): CookieClaims | null {
  try {
    const raw = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
      'utf8',
    );
    const claims = JSON.parse(text) as CookieClaims;
    return typeof claims.sid === 'string' && now - claims.issuedAt < SESSION_MAX_MS ? claims : null;
  } catch {
    return null;
  }
}

/** Constant-time comparison; false when nothing is expected. */
export function sameSecret(given: string, expected: string | undefined): boolean {
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * `Secure` follows the protocol the browser used (behind Caddy, `X-Forwarded-Proto`): browsers drop a
 * `Secure` cookie sent over plain HTTP, which the VM preview uses inside the VPN.
 */
export const cookieOptions = (request: FastifyRequest) => ({
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
  secure: request.protocol === 'https',
});

export interface NewSession {
  userId: string;
  workspaceId: string;
  kind: 'user' | 'guest';
  /** `auth.sessionHours`, the absolute lifetime. */
  hours: number;
}

/** Starts a session in a workspace, sets the cookie and returns the row's ID and expiry. */
export async function startSession(
  tx: Executor,
  module: ModuleContext,
  reply: FastifyReply,
  session: NewSession,
): Promise<{ sessionId: string; expiresAt: Date }> {
  const now = Date.now();
  const sessionId = newId('ses');
  const ttlMs = session.hours * 60 * 60 * 1000;
  const expiresAt = new Date(now + ttlMs);
  await tx.insert(sessions).values({
    id: sessionId,
    kind: session.kind,
    userId: session.userId,
    workspaceId: session.workspaceId,
    createdAt: new Date(now),
    expiresAt,
  });
  reply.setCookie(
    SESSION_COOKIE,
    sealSession({ sid: sessionId, issuedAt: now }, module.env.sessionKey),
    { ...cookieOptions(reply.request), maxAge: ttlMs / 1000 },
  );
  return { sessionId, expiresAt };
}

export async function revokeSession(tx: Executor, sessionId: string): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

/** IAM-FR-10: a member's sessions in one workspace end when they are removed or their role changes. */
export async function revokeSessionsIn(
  tx: Executor,
  workspaceId: string,
  userId: string,
): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(sessions.workspaceId, workspaceId),
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
      ),
    );
}

/** Every other live session of a user (IAM-09 "sign out everywhere else"). */
export async function revokeOtherSessions(
  tx: Executor,
  userId: string,
  keepSessionId: string,
): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId), isNull(sessions.revokedAt)),
    );
}

/** The session ID behind a cookie value, if the seal is valid (the row may still be revoked). */
export const sessionIdOf = (module: ModuleContext, value: string | undefined) =>
  value ? (openSession(value, module.env.sessionKey)?.sid ?? null) : null;

/** The request context behind a cookie value: a live session whose user is still a member. */
export async function lookupContext(
  module: ModuleContext,
  value: string | undefined,
): Promise<RequestContext | null> {
  const sid = sessionIdOf(module, value);
  if (!sid || !module.db) return null;
  const [row] = await module.db.db
    .select({
      kind: sessions.kind,
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
      workspaceId: workspaces.id,
      workspaceKind: workspaces.kind,
      workspaceName: workspaces.name,
      role: memberships.role,
    })
    .from(sessions)
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, sessions.workspaceId), eq(workspaces.status, 'active')),
    )
    .innerJoin(
      memberships,
      and(
        eq(memberships.workspaceId, sessions.workspaceId),
        eq(memberships.userId, sessions.userId),
      ),
    )
    .where(
      and(eq(sessions.id, sid), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())),
    );
  if (!row) return null;
  return {
    actor: { kind: row.kind === 'guest' ? 'guest' : 'user', userId: row.userId, sessionId: sid },
    workspace: {
      id: row.workspaceId,
      kind: row.workspaceKind === 'demo' ? 'demo' : 'standard',
      role: roleOf(row.role),
      name: row.workspaceName,
    },
    session: { expiresAt: row.expiresAt },
    config: await module.settings.forWorkspace(row.workspaceId),
  };
}

/** Registered on the root instance, before routes, so the check covers every module's /api route. */
export async function registerSignInCheck(
  app: FastifyInstance,
  module: ModuleContext,
): Promise<void> {
  await app.register(cookie);
  app.decorateRequest('ctx', null);
  app.addHook('onRequest', async (request) => {
    if (!isApiRequest(request) || request.routeOptions.config?.public) return;
    request.ctx = await lookupContext(module, request.cookies[SESSION_COOKIE]);
    if (!request.ctx) throw new AppError('E_UNAUTHENTICATED', 'Sign in to continue.');
  });
}
