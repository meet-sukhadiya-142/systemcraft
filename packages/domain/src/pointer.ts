import { z } from 'zod';

// RFC 6901 JSON Pointers (CONTRACTS §2), e.g. `/regimes/peak/nodes/db1/rho`.
export const JSON_POINTER_PATTERN = /^(?:\/(?:[^~/]|~[01])*)*$/;
export const JsonPointer = z
  .string()
  .regex(JSON_POINTER_PATTERN, 'Expected an RFC 6901 JSON Pointer');

export function isJsonPointer(value: string): boolean {
  return JSON_POINTER_PATTERN.test(value);
}

export function escapePointerToken(token: string): string {
  return token.replaceAll('~', '~0').replaceAll('/', '~1');
}

export function unescapePointerToken(token: string): string {
  return token.replaceAll('~1', '/').replaceAll('~0', '~');
}

export function formatPointer(tokens: readonly (string | number)[]): string {
  return tokens.map((token) => `/${escapePointerToken(String(token))}`).join('');
}

/** Returns the unescaped tokens, or `null` when the text is not a valid pointer. */
export function parsePointer(pointer: string): string[] | null {
  if (!isJsonPointer(pointer)) return null;
  return pointer === '' ? [] : pointer.slice(1).split('/').map(unescapePointerToken);
}

const ARRAY_INDEX = /^(?:0|[1-9][0-9]*)$/;

/** Resolves a pointer inside parsed JSON; `found: false` when any step is missing. */
export function resolvePointer(
  root: unknown,
  pointer: string,
): { found: true; value: unknown } | { found: false } {
  const tokens = parsePointer(pointer);
  if (tokens === null) return { found: false };
  let current: unknown = root;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!ARRAY_INDEX.test(token)) return { found: false };
      const index = Number(token);
      if (index >= current.length) return { found: false };
      current = current[index];
    } else if (typeof current === 'object' && current !== null && Object.hasOwn(current, token)) {
      current = (current as Record<string, unknown>)[token];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}
