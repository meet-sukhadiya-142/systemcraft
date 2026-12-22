import type { DbHandle } from '@systemcraft/db';
import type { SessionScope } from '@systemcraft/domain';
import type { Env } from '../config/env.js';
import type { AiStatus } from '../llm/discovery.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { ComputePool } from '../compute/pool.js';
import type { Lifecycle } from '../lifecycle/shutdown.js';
import type { createAiJobLimiter, createLoginLimiter } from '../security/rate-limit.js';
import type { Readiness } from './readiness.js';

/** What the access check puts on each request (module 06 owns the full model). */
export interface SessionClaims {
  sid: string;
  scope: SessionScope;
  issuedAt: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    session: SessionClaims | null;
  }
  interface FastifyContextConfig {
    /** Exempt from the access check: session, /api/meta and the health checks. */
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
