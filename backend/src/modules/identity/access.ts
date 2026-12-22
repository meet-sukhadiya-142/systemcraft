import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import { AppError, type SessionScope } from '@systemcraft/domain';
import type { ModuleContext, SessionClaims } from '#core/http/context.js';
import type { FastifyInstance } from 'fastify';

// Core-release stand-in for module 06: an access code buys an encrypted, stateless session cookie.
// The server keeps no session table, so any instance with the same SESSION_SECRET accepts it.

export const SESSION_COOKIE = 'sc_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function sealSession(claims: SessionClaims, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(claims), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The claims, or null when the value is forged, corrupted, from another key or expired. */
export function openSession(value: string, key: Buffer, now = Date.now()): SessionClaims | null {
  try {
    const raw = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
      'utf8',
    );
    const claims = JSON.parse(text) as SessionClaims;
    return now - claims.issuedAt < SESSION_TTL_MS ? claims : null;
  } catch {
    return null;
  }
}

const sameCode = (given: string, expected: string | undefined): boolean => {
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** The scope an access code grants, compared in constant time; null when it matches neither. */
export function scopeFor(code: string, ctx: ModuleContext): SessionScope | null {
  if (sameCode(code, ctx.env.accessCode)) return 'team';
  if (sameCode(code, ctx.env.judgeAccessCode)) return 'judge';
  return null;
}

/** Registered on the root instance, before routes, so the check covers every module's /api route. */
export async function registerAccessCheck(app: FastifyInstance, ctx: ModuleContext): Promise<void> {
  await app.register(cookie);
  app.addHook('onRequest', async (request) => {
    const value = request.cookies[SESSION_COOKIE];
    request.session = value ? openSession(value, ctx.env.sessionKey) : null;
    if (!request.url.startsWith('/api/') || request.routeOptions.config?.public) return;
    if (!request.session) throw new AppError('E_UNAUTHENTICATED', 'Sign in with the access code.');
  });
}
