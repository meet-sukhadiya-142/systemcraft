import type { Issue } from '@systemcraft/domain';

// A§8.2: the engine never hashes NaN or ±Infinity. JSON cannot carry them, but an in-memory caller (the preview
// worker, a scenario patch) can, so evaluate() checks the input before anything else.

function escape(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

/** JSON Pointer of the first non-finite number in `value`, or null. */
export function firstNonFinite(value: unknown, pointer = ''): string | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? null : pointer || '/';
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = firstNonFinite(item, `${pointer}/${String(index)}`);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }
  if (value !== null && typeof value === 'object') {
    const entries: [string, unknown][] = Object.entries(value);
    for (const [key, item] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const found = firstNonFinite(item, `${pointer}/${escape(key)}`);
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
}

export function numericRangeIssue(field: string): Issue {
  return {
    code: 'E_NUMERIC_RANGE',
    severity: 'error',
    message: 'A number is not finite (NaN or Infinity); the input cannot be evaluated or hashed',
    field,
  };
}
