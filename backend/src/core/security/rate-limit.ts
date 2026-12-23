import rateLimit from '@fastify/rate-limit';
import { AppError } from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../config/env.js';
import { isApiRequest } from '../http/paths.js';

// Platform §2.3 limits, keyed by user and workspace (module 06 IAM-08) with their values from the settings
// resolver (module 07). In-memory is correct while one process serves the API (ROLE=all); a replicated API
// makes them per instance (documented; OPS-02 moves them into PostgreSQL).

/** Counts events per key in a sliding window. */
export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const since = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((at) => at > since);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** Seconds until the key may act again, or 0 when it is under the limit (`limit` overrides the default). */
  retryAfter(key: string, limit = this.limit): number {
    const list = this.recent(key);
    if (list.length < limit) return 0;
    // The key may act again once enough of its oldest hits leave the window to drop below the limit.
    const freeing = list[list.length - limit]!;
    return Math.max(1, Math.ceil((freeing + this.windowMs - this.now()) / 1000));
  }

  hit(key: string): void {
    this.hits.set(key, [...this.recent(key), this.now()]);
  }
}

export const rateLimited = (retryAfterSec: number) =>
  new AppError('E_RATE_LIMITED', `Too many requests; retry in ${retryAfterSec} s.`, {
    details: [{ retryAfterSec }],
  });

const TEN_MINUTES = 10 * 60 * 1000;

/** Failed sign-ins per IP and per email, and wrong sign-up access codes per IP (successes don't count). */
export const createLoginLimiter = (env: Env) =>
  new SlidingWindow(env.rateLimits.loginFailures, TEN_MINUTES);

/**
 * AI job creation (IAM-FR-14): per user and per workspace, and both must pass, so one user cannot use up a
 * workspace's share and one workspace never throttles another. Module 08 calls `check` before inserting a
 * job and `hit` after; the limits are the request's effective `limits.aiJobsPer*` settings.
 */
export function createAiJobLimiter(env: Env) {
  const window = new SlidingWindow(env.rateLimits.aiJobs, TEN_MINUTES);
  type Limits = { perUser: number; perWorkspace: number };
  return {
    check: (userKey: string, workspaceId: string, limits: Limits) =>
      Math.max(
        window.retryAfter(`u:${userKey}`, limits.perUser),
        window.retryAfter(`w:${workspaceId}`, limits.perWorkspace),
      ),
    hit: (userKey: string, workspaceId: string) => {
      window.hit(`u:${userKey}`);
      window.hit(`w:${workspaceId}`);
    },
  };
}

/**
 * The key a signed-in caller is limited by: the user, except the shared Judges account, whose guests are
 * limited per session so one judge never throttles another.
 */
export const callerKey = (ctx: {
  actor: { kind: 'user' | 'guest'; userId: string; sessionId: string };
}) => (ctx.actor.kind === 'guest' ? `s:${ctx.actor.sessionId}` : ctx.actor.userId);

/** General API limit per user (per IP before sign-in); health checks and static files are exempt. */
export async function registerApiRateLimit(app: FastifyInstance, env: Env): Promise<void> {
  await app.register(rateLimit, {
    // Route-level hooks run after the identity module's global onRequest hook, so the context is set.
    max: (request) => request.ctx?.config['limits.apiPerUserPerMin'] ?? env.rateLimits.apiPerMin,
    timeWindow: 60_000,
    allowList: (request) => !isApiRequest(request),
    keyGenerator: (request) => (request.ctx ? `u:${callerKey(request.ctx)}` : `ip:${request.ip}`),
    errorResponseBuilder: (_request, context) => {
      const error = rateLimited(Math.ceil(context.ttl / 1000));
      return Object.assign(error, { statusCode: 429 });
    },
  });
}
