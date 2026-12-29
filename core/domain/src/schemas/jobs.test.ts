import { describe, expect, it } from 'vitest';
import { createJobRequestSchema, jobInputSchema } from './jobs.js';

const base = { projectId: 'prj_aaaaaaaaaaaaaaaa', idempotencyKey: 'key-0001' };

describe('AI-01: a new job needs non-blank text', () => {
  it.each(['', '     ', '\n\n\t', '\u200b \u200d'])(
    'refuses a blank advise question %j',
    (question) => {
      const parsed = createJobRequestSchema.safeParse({
        ...base,
        kind: 'advise',
        input: { kind: 'advise', question },
      });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((i) => i.path.join('/'))).toEqual(['input/question']);
    },
  );

  it('refuses a blank draft requirement', () => {
    const parsed = createJobRequestSchema.safeParse({
      ...base,
      kind: 'draft',
      input: { kind: 'draft', requirement: '   ' },
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.path.join('/'))).toEqual(['input/requirement']);
  });

  it('refuses a blank report question but allows none', () => {
    const report = (input: object) =>
      createJobRequestSchema.safeParse({
        ...base,
        kind: 'report',
        input: { kind: 'report', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', ...input },
      }).success;
    expect(report({ question: ' ' })).toBe(false);
    expect(report({})).toBe(true);
  });

  it('accepts text around whitespace, and stored job inputs stay readable', () => {
    expect(
      createJobRequestSchema.safeParse({
        ...base,
        kind: 'advise',
        input: { kind: 'advise', question: '  Why is the database amber?  ' },
      }).success,
    ).toBe(true);
    // Rows written before the check (or by tests) still parse; only submission is checked.
    expect(jobInputSchema.safeParse({ kind: 'advise', question: '' }).success).toBe(true);
  });
});
