import { z } from 'zod';
import { ISSUE_CODE_PARAM } from './errors.js';

// CONTRACTS §2 text limits (A§10.10): lengths are Unicode code points, so an emoji counts once.

export const LABEL_MAX = 60;
export const REQUIREMENT_MAX = 2000;

export const codePointLength = (text: string): number => [...text].length;

// C0 and C1 control characters, plus the Unicode line and paragraph separators.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Label sanitiser: NFC, control characters become spaces, whitespace collapsed, trimmed. */
export const sanitiseLabel = (text: string): string =>
  text.normalize('NFC').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();

const limited = (max: number) =>
  z.string().refine((value) => codePointLength(value) <= max, {
    message: `At most ${max} characters`,
    params: { [ISSUE_CODE_PARAM]: 'E_TEXT_LIMIT', max },
  });

// Codecs, not plain transforms, so response serialisation (which encodes) can emit stored text: stored text
// is already sanitised, so encoding is the identity.

/** A label after sanitising, at most 60 code points. */
export const labelSchema = z
  .codec(z.string(), z.string(), { decode: sanitiseLabel, encode: (text) => text })
  .pipe(limited(LABEL_MAX));

/** Requirement text, at most 2,000 code points (kept as written, only NFC-normalised). */
export const requirementTextSchema = z
  .codec(z.string(), z.string(), {
    decode: (text) => text.normalize('NFC'),
    encode: (text) => text,
  })
  .pipe(limited(REQUIREMENT_MAX));
