import { describe, expect, it } from 'vitest';
import { pct, seconds, usdCompact } from './format';

describe('usdCompact', () => {
  it.each([
    [288_000_000, '$288'],
    [999_400_000, '$999'],
    [1_000_000_000, '$1k'],
    [2_412_000_000, '$2.4k'],
    [12_345_000_000, '$12k'],
  ])('%i micro-USD → %s', (micro, text) => {
    expect(usdCompact(micro)).toBe(text);
  });
});

describe('seconds', () => {
  it('picks s, min or h and names an unbounded drain', () => {
    expect(seconds(30)).toBe('30 s');
    expect(seconds(237.4)).toBe('4 min');
    expect(seconds(5400)).toBe('1.5 h');
    expect(seconds('unbounded')).toBe('never');
  });
});

describe('ENG-03 utilisation never contradicts its A§8.7 band', () => {
  it.each([
    [0.6999, '69.9%'],
    [0.6951, '69.5%'],
    [0.7, '70%'],
    [0.6949, '69%'],
    [0.8, '80%'],
    [0.95, '95%'],
    [0.9504, '95.1%'],
    [0.9549, '95.5%'],
    [0.9551, '96%'],
    [2, '200%'],
    [800_000, '80,000,000%'],
  ])('%f → %s', (fraction, text) => {
    expect(pct(fraction)).toBe(text);
  });

  it('passes markers through', () => {
    expect(pct('unbounded')).toBe('unbounded');
  });
});
