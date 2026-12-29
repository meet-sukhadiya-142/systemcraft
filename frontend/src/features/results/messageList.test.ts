import type { MeasuredCheck, NodeMetrics } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { healthText } from './health';
import { checkValue, checkValues, issueText } from './messageList';

const budget = (actual: number, target: number, status: 'PASS' | 'FAIL') =>
  ({ check: 'budget', status, actual, target, unit: 'microUSD' }) as MeasuredCheck;

describe('ENG-05 a check never reads the same on both sides when it fails', () => {
  it('ENG-05: a budget typed as the shown cost ($3,341.34) shows the micro-dollars that fail it', () => {
    expect(checkValues(budget(3_341_340_879, 3_341_340_000, 'FAIL'))).toEqual([
      '$3,341.340879/mo',
      '$3,341.34/mo',
    ]);
  });

  it('ENG-05: amounts that differ by cents show cents', () => {
    expect(checkValues(budget(3_341_340_879, 3_341_000_000, 'FAIL'))).toEqual([
      '$3,341.34/mo',
      '$3,341.00/mo',
    ]);
  });

  it('ENG-05: amounts that already differ keep the short form', () => {
    expect(checkValues(budget(3_341_340_879, 4_000_000_000, 'PASS'))).toEqual([
      '$3,341/mo',
      '$4,000/mo',
    ]);
  });
});

describe('ENG-03 utilisation text agrees with the health band', () => {
  const metrics = (rho: number, health: NodeMetrics['health']) =>
    ({ rho, health, binding: 'cpu' }) as NodeMetrics;

  it('ENG-03: 95.04% Critical reads 95.1%, 69.99% Healthy reads 69.9%', () => {
    expect(healthText(metrics(0.9504, 'critical'))).toBe('95.1% cpu · Critical');
    expect(healthText(metrics(0.6999, 'healthy'))).toBe('69.9% cpu · Healthy');
    expect(healthText(metrics(0.95, 'warning'))).toBe('95% cpu · Warning');
    expect(healthText(metrics(0.7, 'warning'))).toBe('70% cpu · Warning');
  });

  it('ENG-03: the throughput check shows 95.1% against the 95% limit', () => {
    expect(checkValue(0.9504, 'ratio')).toBe('95.1%');
    expect(checkValue(0.95, 'ratio')).toBe('95%');
  });
});

describe('ENG-06 an out-of-range number names the values to change', () => {
  it('ENG-06: E_NUMERIC_RANGE reads in words, not micro-USD', () => {
    const text = issueText({
      code: 'E_NUMERIC_RANGE',
      message:
        'A value is out of the supported numeric range: Amount 200500492172249500 micro-USD is out of the safe range',
    });
    expect(text).toContain('Lower Traffic (at most 10,000,000 RPS)');
    expect(text).not.toContain('micro-USD');
  });
});
