import { describe, expect, it } from 'vitest';
import { missingCompanies, namedCompanies } from '../src/index.js';

// AIA-10 · how many outside companies a requirement names, in any kind of system.

const counts = (text: string) =>
  Object.fromEntries(namedCompanies(text).map((n) => [n.kind, n.count]));

describe('the outside companies a requirement names', () => {
  it.each([
    ['the server asks three outside bidders for a price', { third_party: 3 }],
    ['We compare prices from 5 airlines for each search', { third_party: 5 }],
    ['Orders ship through four carriers', { third_party: 4 }],
    ['Checkout uses two payment providers', { payment: 2 }],
    ['A credit check calls 2 external credit bureaus', { third_party: 2 }],
    ['It integrates with six third-party map APIs', { third_party: 6 }],
    ['Uses two payment providers and compares three insurers', { payment: 2, third_party: 3 }],
    ['Gets quotes from three carriers and two insurers', { third_party: 5 }],
  ])('%j', (text, expected) => expect(counts(text)).toEqual(expected));

  it('the same companies named twice count once', () => {
    const text =
      'Asks three outside bidders. The three bidders reply. It calls all three providers.';
    expect(counts(text)).toEqual({ third_party: 3 });
  });

  it.each([
    'Used by three banks and 500 shops',
    'Three external teams manage it',
    'Runs on two cloud providers',
    'Sends mail through two email providers',
    'Flash-sale checkout, 2,000 RPS normally, 10x peaks, $3,000/month',
    'Two regions, 3 replicas, 5 services and four external users',
    'Bids are cached for 10 seconds, 1,500 RPS, version 2.3 providers',
    'An outside payment provider takes the money',
    '20 suppliers send us files',
  ])('nothing in %j', (text) => expect(counts(text)).toEqual({}));

  it('a design with fewer of them is short, one with as many or more is not', () => {
    const outside = (n: number, standsFor: 'payment' | 'third_party' = 'third_party') => ({
      nodes: Array.from({ length: n }, (_, i) => ({
        id: `x${i}`,
        type: 'compute',
        variant: 'compute.fargate',
        label: 'X',
        config: {},
        standsFor,
      })),
    });
    const text = 'It asks three outside bidders';
    expect(missingCompanies(text, outside(2))).toEqual([
      { kind: 'third_party', count: 3, drawn: 2, words: ['three outside bidders'] },
    ]);
    expect(missingCompanies(text, outside(3))).toEqual([]);
    expect(missingCompanies(text, outside(4))).toEqual([]);
    // A payment provider is not one of the bidders.
    expect(missingCompanies(text, outside(3, 'payment'))[0]?.drawn).toBe(0);
  });
});
