import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import secureSession from '@fastify/secure-session';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError, type AccessScope, type SessionScope } from '@systemcraft/domain';
import type { AppConfig } from '../../core/config/env.js';
import { isApiPath } from '../../core/http/paths.js';

// Module 01 §2.3 step 2 and module 06 [GD-4, GD-5]: an access code buys an encrypted, HttpOnly session cookie; every /api route except those
// marked `config.public` needs one. Projects are always looked up with the session's scope.

export const SESSION_COOKIE = 'sc_session';
export const SESSION_MAX_AGE_SEC = 43_200;
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SEC * 1_000;
/** Tolerated clock difference for a payload issued "in the future" by another process. */
const ISSUED_AT_SKEW_MS = 60_000;

export type Access = { sid: string; scope: SessionScope };

declare module '@fastify/secure-session' {
  interface SessionData {
    sid: string;
    scope: SessionScope;
    issuedAt: number;
  }
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Reachable without a session (§3.1 step 2). */
    public?: boolean;
  }
  interface FastifyRequest {
    access: Access | null;
  }
}

function digest(code: string): Buffer {
  return createHash('sha256').update(code, 'utf8').digest();
}

/** Constant-time comparison of SHA-256 digests; both codes are always compared. */
export function scopeForCode(submitted: string, config: AppConfig): SessionScope | null {
  const given = digest(submitted);
  const team = timingSafeEqual(given, digest(config.teamAccessCode));
  const judge =
    config.judgeAccessCode !== null && config.appEnv === 'crest'
      ? timingSafeEqual(given, digest(config.judgeAccessCode))
      : false;
  return team ? 'team' : judge ? 'judge' : null;
}

function readAccess(request: FastifyRequest, nowMs: number): Access | null {
  const sid = request.session.get('sid');
  const scope = request.session.get('scope');
  const issuedAt = request.session.get('issuedAt');
  if (
    typeof sid !== 'string' ||
    (scope !== 'team' && scope !== 'judge') ||
    typeof issuedAt !== 'number'
  ) {
    return null;
  }
  // The server enforces the 12 h lifetime itself, whatever the browser does with Max-Age.
  if (nowMs - issuedAt >= SESSION_MAX_AGE_MS || issuedAt - nowMs > ISSUED_AT_SKEW_MS) {
    return null;
  }
  return { sid, scope };
}

export function sessionExpiry(request: FastifyRequest): Date | null {
  const issuedAt = request.session.get('issuedAt');
  return typeof issuedAt === 'number' ? new Date(issuedAt + SESSION_MAX_AGE_MS) : null;
}

/** A fresh session with a 128-bit sid, used as the rate-limit and trace key. */
export function startSession(request: FastifyRequest, scope: SessionScope, nowMs: number): Date {
  request.session.regenerate();
  request.session.set('sid', randomBytes(16).toString('base64url'));
  request.session.set('scope', scope);
  request.session.set('issuedAt', nowMs);
  return new Date(nowMs + SESSION_MAX_AGE_MS);
}

export async function registerAccess(
  app: FastifyInstance,
  config: AppConfig,
  now: () => number,
): Promise<void> {
  await app.register(secureSession, {
    key: config.sessionKey,
    cookieName: SESSION_COOKIE,
    expiry: SESSION_MAX_AGE_SEC,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.secureTransport,
      maxAge: SESSION_MAX_AGE_SEC,
    },
  });
  app.decorateRequest('access', null);
  app.addHook('onRequest', async (request) => {
    request.access = readAccess(request, now());
    if (request.routeOptions.config.public === true || !isApiPath(request.url)) {
      return;
    }
    if (request.access === null) {
      throw new AppError('E_UNAUTHENTICATED', 'Log in with the access code first');
    }
  });
}

/** The session of a protected route (the access hook has already rejected anonymous requests). */
export function requireAccess(request: FastifyRequest): Access {
  if (request.access === null) {
    throw new AppError('E_UNAUTHENTICATED', 'Log in with the access code first');
  }
  return request.access;
}

/** Scopes a session may read: its own and the seeded samples. Writes use the session scope alone. */
export function readableScopes(access: Access): [AccessScope, AccessScope] {
  return [access.scope, 'sample'];
}
