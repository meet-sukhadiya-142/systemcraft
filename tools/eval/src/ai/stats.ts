// Module 18 §2.6 / EVR-FR-09: proportions as k/n with a 95% Wilson interval (z = 1.96); n = 0 is
// "not assessed". tools/ is not a deterministic package, so Math.sqrt is allowed.

export const WILSON_Z = 1.96;

export interface WilsonInterval {
  k: number;
  n: number;
  centre: number;
  low: number;
  high: number;
}

/** Wilson score interval for k/n; null when n = 0 ("not assessed"). */
export function wilson(k: number, n: number, z: number = WILSON_Z): WilsonInterval | null {
  if (n === 0) return null;
  const p = k / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return {
    k,
    n,
    centre,
    low: Math.max(0, centre - half),
    high: Math.min(1, centre + half),
  };
}

export const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

/** Nearest-rank percentile over a sorted-or-unsorted sample; null when empty. */
export function percentile(xs: number[], q: number): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((q / 100) * sorted.length)));
  return sorted[rank - 1]!;
}

export const p50 = (xs: number[]): number | null => percentile(xs, 50);
export const p95 = (xs: number[]): number | null => percentile(xs, 95);
