import type { Health } from '@systemcraft/domain';

// Deterministic arithmetic (A§8.2): only + − × ÷, comparisons, floor, ceil, min, max and abs. Powers are
// loops. Utilisation is kept as a fraction so health boundaries compare scaled values (100·λ vs 70·μ).

/** A utilisation as demand ÷ capacity, kept unreduced so boundary checks need no division. */
export interface Frac {
  num: number;
  den: number;
}

export const frac = (num: number, den: number): Frac => ({ num, den });

/** a + b; with equal denominators the demands simply add (keeps chart cases exact). */
export const addFrac = (a: Frac, b: Frac): Frac =>
  a.den === b.den
    ? { num: a.num + b.num, den: a.den }
    : { num: a.num * b.den + b.num * a.den, den: a.den * b.den };

export const fracValue = (f: Frac): number | 'unbounded' => {
  if (f.den === 0) return f.num > 0 ? 'unbounded' : 0;
  return f.num / f.den;
};

/** Orders utilisations; `unbounded` beats every number. */
export const fracGreater = (a: Frac, b: Frac): boolean => {
  const av = fracValue(a);
  const bv = fracValue(b);
  if (av === 'unbounded') return bv !== 'unbounded';
  if (bv === 'unbounded') return false;
  return av > bv;
};

export const HEALTHY_LIMIT = 70;
export const CRITICAL_LIMIT = 95;

/** A§8.7 health on the unrounded ratio: Healthy < 0.70 ≤ Warning ≤ 0.95 < Critical. */
export function classify(f: Frac): Exclude<Health, 'idle' | 'elastic'> {
  if (f.den === 0) return f.num > 0 ? 'critical' : 'healthy';
  const scaled = 100 * f.num;
  if (scaled < HEALTHY_LIMIT * f.den) return 'healthy';
  if (scaled <= CRITICAL_LIMIT * f.den) return 'warning';
  return 'critical';
}

/** Expected attempts A = 1 + p + p² + … + pⁿ, computed with a loop (`route.attempts`). */
export function expectedAttempts(failureRate: number, maxRetries: number): number {
  let total = 1;
  let term = 1;
  for (let i = 0; i < maxRetries; i += 1) {
    term *= failureRate;
    total += term;
  }
  return total;
}

export interface ErlangResult {
  /** Offered load a = λ·S̄ ÷ 1,000 (Erlangs). */
  a: number;
  rho: number;
  /** Probability of waiting, Erlang C. */
  c: number;
  /** Mean wait in ms, or Infinity when ρ ≥ 1. */
  waitMs: number;
}

/**
 * M/M/c waiting time (`latency.erlangC`, A§8.8). Erlang B by recursion (no factorials or powers), then
 * C = B ÷ (1 − ρ(1 − B)) and W_q = C·S̄ ÷ (c(1 − ρ)). Zero arrivals wait 0; ρ ≥ 1 is unstable.
 */
export function erlangC(servers: number, lambdaPerSec: number, serviceMs: number): ErlangResult {
  const a = (lambdaPerSec * serviceMs) / 1000;
  const rho = a / servers;
  if (lambdaPerSec <= 0) return { a: 0, rho: 0, c: 0, waitMs: 0 };
  if (rho >= 1) return { a, rho, c: 1, waitMs: Number.POSITIVE_INFINITY };
  let b = 1;
  for (let k = 1; k <= servers; k += 1) {
    b = (a * b) / (k + a * b);
    if (b === 0) break;
  }
  const c = b / (1 - rho * (1 - b));
  return { a, rho, c, waitMs: (c * serviceMs) / (servers * (1 - rho)) };
}

/** Readable number for derivation text: shortest form, at most 4 decimals (exactly specified toFixed). */
export function fmt(value: number | string): string {
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return 'unstable';
  if (Number.isInteger(value)) return String(value);
  const fixed = value.toFixed(4).replace(/\.?0+$/, '');
  return fixed === '-0' ? '0' : fixed;
}

/** Infinity (unstable) → 'unstable' for output; never hash a non-finite number. */
export const finiteOr = (value: number): number | 'unstable' =>
  Number.isFinite(value) ? value : 'unstable';

/** −0 → 0 so it never reaches canonical JSON as a distinct value. */
export const clean = (value: number): number => (Object.is(value, -0) ? 0 : value);
