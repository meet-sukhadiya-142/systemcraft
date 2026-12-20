import type { Health } from '@systemcraft/domain';

// A§8.7 health on unrounded values: Healthy if ρ < 0.70, Warning if 0.70 ≤ ρ ≤ 0.95, Critical if ρ > 0.95. A ratio is
// kept as demand and capacity and compared scaled (100·λ vs 70·μ and 95·μ), so exact boundaries classify identically
// in every runtime.

export type Ratio = { demand: number; capacity: number };

export function ratioValue(ratio: Ratio): number | 'unbounded' {
  if (ratio.capacity > 0) {
    return ratio.demand / ratio.capacity;
  }
  return ratio.demand > 0 ? 'unbounded' : 0;
}

export function classify(ratio: Ratio): Health {
  if (ratio.demand <= 0) {
    return 'idle';
  }
  if (ratio.capacity <= 0) {
    return 'critical';
  }
  const scaled = 100 * ratio.demand;
  if (scaled < 70 * ratio.capacity) {
    return 'healthy';
  }
  return scaled <= 95 * ratio.capacity ? 'warning' : 'critical';
}

/** Orders two ratios without dividing: a·d vs c·b (an unbounded ratio is the largest). */
export function compareRatios(a: Ratio, b: Ratio): number {
  const left =
    a.capacity <= 0 ? (a.demand > 0 ? Number.POSITIVE_INFINITY : 0) : a.demand * b.capacity;
  const right =
    b.capacity <= 0 ? (b.demand > 0 ? Number.POSITIVE_INFINITY : 0) : b.demand * a.capacity;
  if (a.capacity <= 0 || b.capacity <= 0) {
    const va = a.capacity <= 0 ? left : a.demand / a.capacity;
    const vb = b.capacity <= 0 ? right : b.demand / b.capacity;
    return va < vb ? -1 : va > vb ? 1 : 0;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}
