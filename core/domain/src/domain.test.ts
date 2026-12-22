import { describe, expect, it } from 'vitest';
import {
  AppError,
  ISSUE_CODE_PARAM,
  basisIdSchema,
  codePointLength,
  fromPointer,
  idSchema,
  labelSchema,
  metaSchema,
  requirementTextSchema,
  sanitiseLabel,
  slugSchema,
  toPointer,
} from './index.js';

const appCodes = (result: { error?: { issues: { code: string; params?: unknown }[] } }) =>
  result.error?.issues.map((issue) =>
    issue.code === 'custom'
      ? (issue.params as Record<string, unknown> | undefined)?.[ISSUE_CODE_PARAM]
      : issue.code,
  );

describe('text limits', () => {
  const emoji = '🚀';

  it('counts an emoji as one code point', () => {
    expect(emoji.length).toBe(2);
    expect(codePointLength(emoji)).toBe(1);
  });

  it('accepts a 60-code-point label with an emoji and rejects 61 with E_TEXT_LIMIT', () => {
    expect(labelSchema.safeParse(emoji + 'a'.repeat(59)).success).toBe(true);
    const tooLong = labelSchema.safeParse(emoji + 'a'.repeat(60));
    expect(appCodes(tooLong)).toEqual(['E_TEXT_LIMIT']);
  });

  it('sanitises labels before measuring them', () => {
    expect(sanitiseLabel('  Cafe\u0301\u0000 \t\n API\u2028gw ')).toBe('Café API gw');
    expect(labelSchema.parse(`${' '.repeat(10)}${'a'.repeat(60)}`)).toHaveLength(60);
  });

  it('limits requirement text to 2,000 code points', () => {
    expect(requirementTextSchema.safeParse('a'.repeat(2000)).success).toBe(true);
    expect(appCodes(requirementTextSchema.safeParse('a'.repeat(2001)))).toEqual(['E_TEXT_LIMIT']);
  });
});

describe('IDs', () => {
  it('accepts prefix + 16 base32 characters only', () => {
    const project = idSchema('prj');
    expect(project.safeParse('prj_abcdefghijklmn23').success).toBe(true);
    expect(project.safeParse('prj_abcdefghijklmn2').success).toBe(false);
    expect(project.safeParse('prj_abcdefghijklmn01').success).toBe(false);
    expect(project.safeParse('ver_abcdefghijklmn23').success).toBe(false);
    expect(basisIdSchema.safeParse(`bas_${'a'.repeat(52)}`).success).toBe(true);
  });

  it('accepts slugs up to 40 characters', () => {
    expect(slugSchema.safeParse(`a${'b'.repeat(39)}`).success).toBe(true);
    expect(slugSchema.safeParse(`a${'b'.repeat(40)}`).success).toBe(false);
    expect(slugSchema.safeParse('1abc').success).toBe(false);
  });
});

describe('JSON Pointers', () => {
  it('escapes ~ and / and round-trips', () => {
    const path = ['regimes', 'peak', 'a/b~c', 0];
    expect(toPointer(path)).toBe('/regimes/peak/a~1b~0c/0');
    expect(fromPointer(toPointer(path))).toEqual(['regimes', 'peak', 'a/b~c', '0']);
    expect(toPointer([])).toBe('');
  });
});

describe('AppError', () => {
  it('takes its status from the registry unless overridden', () => {
    expect(new AppError('E_STALE_PARENT', 'moved').status).toBe(409);
    expect(new AppError('E_ACCESS_DENIED', 'team only', { status: 403 }).status).toBe(403);
  });
});

describe('meta', () => {
  it('never carries gateway fields', () => {
    const shape = Object.keys(metaSchema.shape);
    expect(shape.filter((key) => /llm|gateway|key|route(?!sVerified)/i.test(key))).toEqual([]);
  });
});
