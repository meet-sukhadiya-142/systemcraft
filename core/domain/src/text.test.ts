import { describe, expect, it } from 'vitest';
import { labelSchema, requirementTextSchema, sanitiseLabel } from './text.js';
import { signupRequestSchema, workspaceNameSchema } from './schemas/identity.js';

describe('label sanitiser', () => {
  it('ACC-12 a label made only of zero-width characters becomes empty', () => {
    expect(sanitiseLabel('​​')).toBe('');
    expect(sanitiseLabel(' ​‍⁠﻿ ')).toBe('');
    expect(labelSchema.parse('​')).toBe('');
  });

  it('ACC-12 names and workspace names made only of invisible characters are refused as required', () => {
    const signup = signupRequestSchema.safeParse({
      firstName: '​​',
      lastName: '​',
      email: 'a@example.com',
      password: 'a long test password',
    });
    expect(signup.success).toBe(false);
    expect(signup.error?.issues.map((issue) => issue.path[0]).sort()).toEqual([
      'firstName',
      'lastName',
    ]);
    expect(workspaceNameSchema.safeParse('​‍').success).toBe(false);
  });

  it('ACC-12 keeps zero-width joiners and tags inside a visible label', () => {
    const family = '\u{1f468}‍\u{1f469}‍\u{1f467}';
    const england = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}';
    expect(sanitiseLabel(`Team ${family}`)).toBe(`Team ${family}`);
    expect(sanitiseLabel(england)).toBe(england);
  });

  it('EDT-01 removes unpaired surrogates so a label always reaches the database as valid text', () => {
    const cut = `${'a'.repeat(59)}\u{1f680} copy`.slice(0, 60);
    expect(cut.endsWith('\ud83d')).toBe(true);
    expect(labelSchema.parse(cut)).toBe('a'.repeat(59));
    expect(sanitiseLabel('x\udc00y')).toBe('xy');
    expect(sanitiseLabel('Rocket \u{1f680}')).toBe('Rocket \u{1f680}');
  });

  it('requirement text may still be empty', () => {
    expect(requirementTextSchema.parse('')).toBe('');
  });
});
