import { describe, expect, it } from 'vitest';
import { seconds, usdCompact } from './format';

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
