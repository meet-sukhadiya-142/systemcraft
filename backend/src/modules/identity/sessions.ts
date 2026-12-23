import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import { type Database, schema } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ModuleContext, RequestAuth } from '#core/http/context.js';
import { isApiRequest } from '#core/http/paths.js';
import { newId } from '#core/ids.js';

// Sessions (module 06 §2.3): a `sessions` row per sign-in, and an HttpOnly cookie that carries only the
// session ID, sealed with AES-256-GCM under SESSION_SECRET. The row makes sign-out immediate; the seal
// stops a guessed or tampered ID from reaching the database at all.

const { sessions, users } = schema;

export const SESSION_COOKIE = 'sc_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * The shared Judges guest account (06 IAM-FR-13). Its password hash is a marker no password can match, so
 * only the judge access code signs in to it; sign-up refuses its address.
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

/** The claims, or null when the value is forged, corrupted, from another key or expired. */
export function openSession(value: string, key: Buffer, now = Date.now()): CookieClaims | null {
  try {
    const raw = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
      'utf8',
    );
    const claims = JSON.parse(text) as CookieClaims;
    return typeof claims.sid === 'string' && now - claims.issuedAt < SESSION_TTL_MS ? claims : null;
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

/** Starts a session for the user, sets the cookie and returns its expiry. */
export async function startSession(
  db: Database,
  ctx: ModuleContext,
  reply: FastifyReply,
  userId: string,
): Promise<Date> {
  const now = Date.now();
  const id = newId('ses');
  const expiresAt = new Date(now + SESSION_TTL_MS);
  await db.insert(sessions).values({ id, userId, createdAt: new Date(now), expiresAt });
  reply.setCookie(SESSION_COOKIE, sealSession({ sid: id, issuedAt: now }, ctx.env.sessionKey), {
    ...cookieOptions(reply.request),
    maxAge: SESSION_TTL_MS / 1000,
  });
  return expiresAt;
}

export async function revokeSession(db: Database, sessionId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

/** The live session behind a cookie value, or null. */
export async function lookupSession(
  ctx: ModuleContext,
  value: string | undefined,
): Promise<RequestAuth | null> {
  const claims = value ? openSession(value, ctx.env.sessionKey) : null;
  if (!claims || !ctx.db) return null;
  const [row] = await ctx.db.db
    .select({ userId: sessions.userId, expiresAt: sessions.expiresAt, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.id, claims.sid),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  if (!row) return null;
  const scope = row.email === JUDGE_EMAIL ? 'judge' : 'team';
  return { sessionId: claims.sid, userId: row.userId, expiresAt: row.expiresAt, scope };
}

/** Registered on the root instance, before routes, so the check covers every module's /api route. */
export async function registerSignInCheck(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await app.register(cookie);
  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request) => {
    if (!isApiRequest(request) || request.routeOptions.config?.public) return;
    request.auth = await lookupSession(ctx, request.cookies[SESSION_COOKIE]);
    if (!request.auth) throw new AppError('E_UNAUTHENTICATED', 'Sign in to continue.');
  });
}
