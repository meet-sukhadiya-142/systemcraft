import { describe, expect, it } from 'vitest';
import { unavailable } from '../src/pipelines/outcomes.js';

const stopped = (reason: 'error' | 'blocked', code: string) =>
  ({ status: 'stopped', reason, code, repairs: 0, origin: 'fixture' }) as const;

describe('AI-04: a request Simulated AI has no answer for', () => {
  it.each(['Understanding the question', 'Reading the requirement', 'The review'])(
    '%s: says Simulated AI has no prepared answer, not that the service did not answer',
    (step) => {
      const outcome = unavailable(stopped('error', 'E_FIXTURE_MISSING'), step);
      expect(outcome.status).toBe('failed');
      expect(outcome.error.code).toBe('E_FIXTURE_MISSING');
      expect(outcome.error.message).toMatch(
        /^Simulated AI has no prepared answer for this request/,
      );
      expect(outcome.error.message).toContain(`so ${step.toLowerCase()} stopped`);
      expect(outcome.error.message).toContain('try one of the suggestions');
      expect(outcome.error.message).not.toContain('did not answer');
    },
  );

  it('a real provider error keeps its own message', () => {
    const outcome = unavailable(stopped('error', 'E_LLM_UNAVAILABLE'), 'The review');
    expect(outcome.error.message).toBe('The review stopped: the AI service did not answer.');
  });
});
