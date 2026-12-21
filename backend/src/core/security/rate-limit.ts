import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { AppError } from '@systemcraft/domain';
import { isApiPath, pathOf } from '../http/paths.js';

// Module 01 §2.3 limits (A§12.1, GD-16), set by RATE_LIMIT_LOGIN_FAILURES, RATE_LIMIT_AI_JOBS and
// RATE_LIMIT_API_PER_MIN (§1.5). Counters are in memory: one process serves the API (ROLE=all). If the API role is ever
// replicated the limits become per instance; the extended release moves them into PostgreSQL-backed admission (OPS-02).

/** Login: failed POST /api/session per IP per 10 minutes; successes do not count. */
export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_WINDOW_MS = 10 * 60_000;
/** AI job creation: per session AND per IP in a sliding 10 minutes (ARCHITECTURE §12.1). */
export const AI_JOB_LIMIT = 10;
export const AI_JOB_WINDOW_MS = 10 * 60_000;
const GENERAL_WINDOW_MS = 60_000;
const SWEEP_THRESHOLD = 10_000;
const EVENT_STREAM = /^\/api\/jobs\/[^/]+\/events$/;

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
 * A sliding-window counter per key. `take` records one use for every key, or none when any key is at its limit, so a
 * refused request never consumes budget. The AI job route (module 08) takes `s:<sid>` and `ip:<address>` together.
 */
export class SlidingWindowLimiter {
  private readonly uses = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Throws 429 E_RATE_LIMITED with Retry-After seconds when any key has used up its window. */
  take(keys: readonly string[], nowMs: number, message: string): void {
    let retryAfterSec = 0;
    for (const key of keys) {
      const recent = this.recent(key, nowMs);
      if (recent.length >= this.limit) {
        const oldest = recent[recent.length - this.limit] ?? nowMs;
        retryAfterSec = Math.max(
          retryAfterSec,
          Math.ceil((oldest + this.windowMs - nowMs) / 1_000),
        );
      }
    }
    if (retryAfterSec > 0) {
      throw new AppError('E_RATE_LIMITED', message, {
        details: [{ retryAfterSec: Math.max(1, retryAfterSec) }],
      });
    }
    for (const key of keys) {
      this.uses.set(key, [...this.recent(key, nowMs), nowMs]);
    }
    if (this.uses.size > SWEEP_THRESHOLD) {
      for (const [key, times] of this.uses) {
        if (times.every((at) => nowMs - at >= this.windowMs)) {
          this.uses.delete(key);
        }
      }
    }
  }

  private recent(key: string, nowMs: number): number[] {
    return (this.uses.get(key) ?? []).filter((at) => nowMs - at < this.windowMs);
  }
}

/** RATE_LIMIT_AI_JOBS per 10 minutes, per session and per IP (both must pass). */
export function aiJobLimiter(limit = AI_JOB_LIMIT): SlidingWindowLimiter {
  return new SlidingWindowLimiter(limit, AI_JOB_WINDOW_MS);
}

/**
 * The general API limit (RATE_LIMIT_API_PER_MIN per minute), keyed by session (by IP before login). Health checks, the
 * SPA and event streams are exempt. Registered after the access hook, so the key sees the session.
 */
export async function registerGeneralRateLimit(
  app: FastifyInstance,
  options: { maxPerMinute: number },
): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    max: options.maxPerMinute,
    timeWindow: GENERAL_WINDOW_MS,
    allowList: (request) => !isApiPath(request.url) || EVENT_STREAM.test(pathOf(request.url)),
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
