/** The part of a TanStack query result that decides whether its failure may replace the page. */
interface Loaded {
  readonly data: unknown;
  readonly error: Error | null;
}

/**
 * The first error that leaves the page with nothing to show. A failed background refresh keeps the data
 * already on screen (TanStack Query keeps it on error), so it must not unmount the page and its unsaved edits.
 */
export function blockingError(...queries: readonly Loaded[]): Error | null {
  for (const q of queries) if (q.error && q.data === undefined) return q.error;
  return null;
}

/** The first error from a background refresh of data that is still on screen. */
export function refreshError(...queries: readonly Loaded[]): Error | null {
  for (const q of queries) if (q.error && q.data !== undefined) return q.error;
  return null;
}
