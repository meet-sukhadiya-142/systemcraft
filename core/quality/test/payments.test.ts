import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decidesPayments } from '../src/index.js';

// AIA-10 · who decides on a payment: this system, or somebody it calls.

describe('a system that decides on payments itself', () => {
  it.each([
    'Shops send us card payments and we approve or decline each one straight away.',
    'Banks send transactions; the service scores every transaction for fraud.',
    'The platform settles payments between merchants every night.',
  ])('%j', (text) => expect(decidesPayments(text)).toBe(true));

  it.each([
    'Customers then book and pay through two payment providers.',
    'Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month',
    'I want a e-commerce platform for 1000 users.',
    'We approve refunds, and payments go through Stripe.',
    'We process payments for our shop.',
    'Hotels are booked through a partner API, admins approve listings, customers pay online.',
    'We approve every order and take the payment.',
    'Employees sign in once and we approve new devices.',
  ])('not %j', (text) => expect(decidesPayments(text)).toBe(false));

  it('of the texts of the past live drafts, only the one that says so', () => {
    const file = new URL('../../../ai/pipelines/test/past/drafts.json', import.meta.url);
    const past = JSON.parse(readFileSync(file, 'utf8')) as { name: string; text: string }[];
    expect(past.length).toBeGreaterThan(20);
    expect(past.filter((p) => decidesPayments(p.text)).map((p) => p.name)).toEqual([
      'card-payments-2',
    ]);
  });
});
