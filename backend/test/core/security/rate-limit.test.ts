import { describe, expect, it } from 'vitest';
import { AppError } from '@systemcraft/domain';
import { aiJobLimiter, SlidingWindowLimiter } from '../../../src/core/security/rate-limit.js';

// Module 01 §2.3: AI job creation is limited per session AND per IP over a sliding 10 minutes (RATE_LIMIT_AI_JOBS);
// a refused request consumes nothing, and the 429 carries the wait in seconds.

const MINUTE = 60_000;

function refused(run: () => void): AppError {
  try {
    run();
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected 429');
}

describe('AI job limiter', () => {
  it('allows RATE_LIMIT_AI_JOBS per session, then answers 429 E_RATE_LIMITED with Retry-After', () => {
    const limiter = aiJobLimiter(3);
    for (let i = 0; i < 3; i += 1) {
      limiter.take(['s:one', 'ip:1.1.1.1'], i * MINUTE, 'Too many AI jobs');
    }
    const error = refused(() =>
      limiter.take(['s:one', 'ip:1.1.1.1'], 3 * MINUTE, 'Too many AI jobs'),
    );
    expect(error).toMatchObject({ code: 'E_RATE_LIMITED', status: 429 });
    // The oldest use (t = 0) leaves the window at t = 10 min: 7 minutes after t = 3 min.
    expect(error.details).toEqual([{ retryAfterSec: 420 }]);
  });

  it('applies the IP key across sessions, so a new session does not reset the limit', () => {
    const limiter = new SlidingWindowLimiter(2, 10 * MINUTE);
    limiter.take(['s:a', 'ip:2.2.2.2'], 0, 'x');
    limiter.take(['s:b', 'ip:2.2.2.2'], 1, 'x');
    expect(refused(() => limiter.take(['s:c', 'ip:2.2.2.2'], 2, 'x')).code).toBe('E_RATE_LIMITED');
  });

  it('consumes nothing on a refusal and frees a slot as the window slides', () => {
    const limiter = new SlidingWindowLimiter(1, 10 * MINUTE);
    limiter.take(['s:a', 'ip:3.3.3.3'], 0, 'x');
    refused(() => limiter.take(['s:a', 'ip:4.4.4.4'], 1, 'x'));
    // ip:4.4.4.4 was not charged by the refused attempt.
    limiter.take(['s:z', 'ip:4.4.4.4'], 2, 'x');
    limiter.take(['s:a', 'ip:3.3.3.3'], 10 * MINUTE, 'x');
  });
});
