import type { NumberRules } from '../inspector/fields';

// Workload field ranges (CONTRACTS §3.1). Out-of-range values stay in the field with their error instead
// of reaching the engine, where they could only fail as an internal numeric-range message (ENG-06).

/** CONTRACTS §3.1: `workload.rps` is at most 10,000,000 (the A§3.9 scale the engine is built for). */
export const MAX_RPS = 10_000_000;

export const RPS_RULES: NumberRules = { min: 0, max: MAX_RPS };

/** The daily peak is traffic too, so the peak rate (RPS × multiplier) stays within the same range. */
export const peakMultiplierRules = (rps: number): NumberRules => ({
  min: 1,
  max: rps > 0 ? Math.max(1, MAX_RPS / rps) : MAX_RPS,
});

/** A 0 ms target can never pass, so the target must be above 0 like the payload (ENG-09). */
export const LATENCY_TARGET_RULES: NumberRules = { above: 0 };
