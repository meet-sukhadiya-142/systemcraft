import { describe, expect, it } from 'vitest';
import { usdCompact } from './format';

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
