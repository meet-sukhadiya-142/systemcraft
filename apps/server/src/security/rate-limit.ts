import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { AppError } from '@systemcraft/domain';
import { isApiPath } from '../http/paths.js';

// DEV-4 §3.1 limits (A§12.1, GD-16). Counters are in memory: one process serves the API (ROLE=all).

/** General API: 300 requests per minute per session (per IP before login), excluding health checks. */
export const GENERAL_RATE_LIMIT = { max: 300, timeWindowMs: 60_000 } as const;

/** Login: 5 failed POST /api/session per IP per 10 minutes; successes do not count. */
export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_WINDOW_MS = 10 * 60_000;
const SWEEP_THRESHOLD = 10_000;

export class LoginFailureLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly limit = LOGIN_FAILURE_LIMIT,
    private readonly windowMs = LOGIN_WINDOW_MS,
  ) {}

  /** Throws 429 E_RATE_LIMITED with the seconds to wait once the address has used up its failures. */
  assertAllowed(ip: string, nowMs: number): void {
    const recent = this.recent(ip, nowMs);
    if (recent.length < this.limit) {
      return;
    }
    const oldest = recent[recent.length - this.limit] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1_000));
    throw new AppError('E_RATE_LIMITED', 'Too many failed access codes; try again later', {
      details: [{ retryAfterSec }],
    });
  }

  recordFailure(ip: string, nowMs: number): void {
    const recent = this.recent(ip, nowMs);
    recent.push(nowMs);
    this.failures.set(ip, recent);
    if (this.failures.size > SWEEP_THRESHOLD) {
      this.sweep(nowMs);
    }
  }

  private recent(ip: string, nowMs: number): number[] {
    return (this.failures.get(ip) ?? []).filter((at) => nowMs - at < this.windowMs);
  }

  private sweep(nowMs: number): void {
    for (const [ip, times] of this.failures) {
      if (times.every((at) => nowMs - at >= this.windowMs)) {
        this.failures.delete(ip);
      }
    }
  }
}

/**
 * The general API limit, keyed by session (by IP before login). Health checks and the SPA are outside /api and exempt.
 * Registered after the access hook, so the key sees the session, and before the routes it applies to.
 */
export async function registerGeneralRateLimit(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    max: GENERAL_RATE_LIMIT.max,
    timeWindow: GENERAL_RATE_LIMIT.timeWindowMs,
    allowList: (request) => !isApiPath(request.url),
    keyGenerator: (request) =>
      request.access === null ? `ip:${request.ip}` : `s:${request.access.sid}`,
    errorResponseBuilder: (_request, context) =>
      new AppError('E_RATE_LIMITED', 'Too many requests; try again later', {
        details: [{ retryAfterSec: Math.max(1, Math.ceil(context.ttl / 1_000)) }],
      }),
  });
}

/** The Retry-After value carried by a rate-limit error, if any. */
export function retryAfterOf(error: AppError): number | null {
  for (const detail of error.details) {
    const value: unknown = detail['retryAfterSec'];
    if (typeof value === 'number') {
      return value;
    }
  }
  return null;
}
