import rateLimit from '@fastify/rate-limit';
import { AppError } from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../config/env.js';
import { isApiRequest } from '../http/paths.js';

// Platform §2.3 limits. In-memory is correct while one process serves the API (ROLE=all); a replicated
// API makes them per instance (documented; OPS-02 moves them into PostgreSQL).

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

  /** Seconds until the key may act again, or 0 when it is under the limit. */
  retryAfter(key: string): number {
    const list = this.recent(key);
    if (list.length < this.limit) return 0;
    return Math.max(1, Math.ceil((list[0]! + this.windowMs - this.now()) / 1000));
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
 * AI job creation: the limit applies per session and per IP, and both must pass (ARCHITECTURE §12.1).
 * Module 08 calls `check` before creating a job and `hit` after.
 */
export function createAiJobLimiter(env: Env) {
  const window = new SlidingWindow(env.rateLimits.aiJobs, TEN_MINUTES);
  return {
    check: (sid: string, ip: string) =>
      Math.max(window.retryAfter(`s:${sid}`), window.retryAfter(`ip:${ip}`)),
    hit: (sid: string, ip: string) => {
      window.hit(`s:${sid}`);
      window.hit(`ip:${ip}`);
    },
  };
}

/** General API limit per session (per IP before login); health checks and static files are exempt. */
export async function registerApiRateLimit(app: FastifyInstance, env: Env): Promise<void> {
  await app.register(rateLimit, {
    max: env.rateLimits.apiPerMin,
    timeWindow: 60_000,
    allowList: (request) => !isApiRequest(request),
    keyGenerator: (request) => request.auth?.sessionId ?? `ip:${request.ip}`,
    errorResponseBuilder: (_request, context) => {
      const error = rateLimited(Math.ceil(context.ttl / 1000));
      return Object.assign(error, { statusCode: 429 });
    },
  });
}
