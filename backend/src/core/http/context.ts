import type { Database, DbHandle } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import type { Env } from '../config/env.js';
import type { AiStatus } from '../llm/discovery.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { ComputePool } from '../compute/pool.js';
import type { Lifecycle } from '../lifecycle/shutdown.js';
import type { createAiJobLimiter, createLoginLimiter } from '../security/rate-limit.js';
import type { Readiness } from './readiness.js';

/** The signed-in account behind a request (module 06 core subset), set by the identity module's hook. */
export interface RequestAuth {
  sessionId: string;
  userId: string;
  expiresAt: Date;
  /** `judge` for the shared Judges guest account (06 IAM-FR-13); every other account is `team`. */
  scope: 'team' | 'judge';
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Null on public routes and before sign-in; every other /api route has it. */
    auth: RequestAuth | null;
  }
  interface FastifyContextConfig {
    /** Exempt from the sign-in check: sign-up, sign-in, sign-out, /api/meta and the health checks. */
    public?: boolean;
  }
}

/** Everything the kernel hands to module plugins (backend/src/modules/index.ts). */
export interface ModuleContext {
  env: Env;
  /** Null only when generating the OpenAPI document. */
  db: DbHandle | null;
  bundles: VerifiedBundles;
  readiness: Readiness;
  lifecycle: Lifecycle;
  compute: ComputePool | null;
  /** Model discovery (module 09); simulated when LLM_TRANSPORT=fixture. */
  ai: AiStatus;
  limiters: {
    login: ReturnType<typeof createLoginLimiter>;
    aiJobs: ReturnType<typeof createAiJobLimiter>;
  };
}

export function requireDb(ctx: ModuleContext): Database {
  if (!ctx.db) throw new AppError('E_UNAVAILABLE', 'The database is not configured.');
  return ctx.db.db;
}

/** `request.auth` on a route the sign-in check guards. */
export function authOf(request: { auth: RequestAuth | null }): RequestAuth {
  if (!request.auth) throw new AppError('E_UNAUTHENTICATED', 'Sign in first.');
  return request.auth;
}
