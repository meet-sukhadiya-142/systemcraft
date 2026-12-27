import { describe, expect, it } from 'vitest';
import { statedShares } from '../src/index.js';

// AIA-10 · the percentages of a requirement that say how much takes a side path.

describe('stated shares', () => {
  it.each([
    [
      '2% of transactions are flagged for review.',
      0.02,
      'writes',
      '2% of transactions are flagged for review',
    ],
    [
      'About 5% of visitors place an order, the rest browse',
      0.05,
      'requests',
      '5% of visitors place an order',
    ],
    [
      '30 percent of users search for a flight',
      0.3,
      'requests',
      '30 percent of users search for a flight',
    ],
    ['only 1.5% are rejected and sent back', 0.015, 'writes', '1.5% are rejected'],
  ])('%j', (text, value, of, words) => {
    expect(statedShares(text)).toEqual([{ value, of, words }]);
  });

  it.each([
    '80% reads, 20% writes',
    '75% of requests hit the cache',
    '99.9% uptime is needed',
    '5% of users are admins',
    'prices are 20% off during the sale',
    'traffic grows 10% every month',
    'keep it 15% under budget',
  ])('nothing in %j', (text) => expect(statedShares(text)).toEqual([]));
});
