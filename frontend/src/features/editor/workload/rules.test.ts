import { describe, expect, it } from 'vitest';
import { numberProblem } from '../inspector/fields';
import { LATENCY_TARGET_RULES, RPS_RULES, peakMultiplierRules } from './rules';

describe('ENG-06 workload values have an upper bound', () => {
  it('ENG-06: traffic above 10,000,000 RPS is refused in the field', () => {
    expect(numberProblem('999999999999', RPS_RULES)).toBe('Must be at most 10,000,000');
    expect(numberProblem('10000000', RPS_RULES)).toBeNull();
    expect(numberProblem('0', RPS_RULES)).toBeNull();
  });

  it('ENG-06: a peak multiplier that takes the peak past 10,000,000 RPS is refused', () => {
    expect(numberProblem('1e9', peakMultiplierRules(1000))).toBe('Must be at most 10,000');
    expect(numberProblem('2', peakMultiplierRules(1000))).toBeNull();
    expect(numberProblem('5', peakMultiplierRules(0))).toBeNull();
  });
});

describe('ENG-09 latency target', () => {
  it('ENG-09: 0 ms is refused like a 0 KB payload', () => {
    expect(numberProblem('0', LATENCY_TARGET_RULES)).toBe('Must be greater than 0');
    expect(numberProblem('0.5', LATENCY_TARGET_RULES)).toBeNull();
  });
});
