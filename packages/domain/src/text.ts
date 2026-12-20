import { z } from 'zod';

// CONTRACTS §2 text limits (A§10.10). Lengths are Unicode code points, so a non-BMP character counts once.
export const REQUIREMENT_MAX_CODE_POINTS = 2000;
export const LABEL_MAX_CODE_POINTS = 60;

/** Zod issue params that make the API answer `E_TEXT_LIMIT` instead of `E_VALIDATION` (see errors.ts). */
export const TEXT_LIMIT_PARAMS = { appCode: 'E_TEXT_LIMIT' } as const;

const CONTROL_CHARACTER = /\p{Cc}/u;
const CONTROL_EXCEPT_WHITESPACE = /(?![\t\n\v\f\r])\p{Cc}/gu;

export function codePointLength(text: string): number {
  return [...text].length;
}

/** NFC, control characters removed, whitespace collapsed to single spaces and trimmed. */
export function sanitiseLabel(raw: string): string {
  return raw.normalize('NFC').replace(CONTROL_EXCEPT_WHITESPACE, '').replace(/\s+/gu, ' ').trim();
}

export function isValidLabel(text: string): boolean {
  const length = codePointLength(text);
  return (
    length >= 1 &&
    length <= LABEL_MAX_CODE_POINTS &&
    text.trim() !== '' &&
    !CONTROL_CHARACTER.test(text)
  );
}

/** Node, group, project and document labels: 1–60 code points, no control characters. Empty → E_VALIDATION, too long → E_TEXT_LIMIT (§5.4). */
export const Label = z
  .string()
  .refine((text) => text.trim() !== '' && !CONTROL_CHARACTER.test(text), {
    message: 'Labels are non-empty and contain no control characters',
  })
  .refine((text) => codePointLength(text) <= LABEL_MAX_CODE_POINTS, {
    message: `Labels are at most ${LABEL_MAX_CODE_POINTS} code points`,
    params: TEXT_LIMIT_PARAMS,
  });

export const RequirementText = z
  .string()
  .refine((text) => codePointLength(text) <= REQUIREMENT_MAX_CODE_POINTS, {
    message: `Requirement text is at most ${REQUIREMENT_MAX_CODE_POINTS} code points`,
    params: TEXT_LIMIT_PARAMS,
  });
