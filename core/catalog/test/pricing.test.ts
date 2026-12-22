import type { PricingSnapshot } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import {
  createPricingProvider,
  defaultRawBundles,
  NumericRangeError,
  parseDecimal,
  roundHalfEven,
} from '../src/index.js';

const snapshot = defaultRawBundles().pricing;
const pricing = createPricingProvider(snapshot);
const micro = (priceId: string, quantity: number): bigint | string => {
  const billed = pricing.bill(priceId, quantity);
  return billed.ok ? billed.microUsd : billed.issue.code;
};

describe('PricingProvider · CAT-01 golden lines', () => {
  it('bills the API gateway across its two tiers', () => {
    // 300 M × $1.00 + 2,328 M × $0.90
    expect(micro('chart.apigw', 2628000000)).toBe(2395200000n);
  });

  it('bills internet egress exactly with round-half-even', () => {
    expect(micro('aws.dataTransfer.internetOut', 4010.009765625)).toBe(360900879n);
  });

  it('prices chart lines as price × quantity in their basis', () => {
    expect(micro('chart.compute.medium', 4 * 730)).toBe(288320000n);
    expect(micro('chart.sql.storage', 100)).toBe(12000000n);
    expect(micro('chart.lb.medium', 730)).toBe(45630000n);
    expect(micro('chart.cache.medium', 2 * 730)).toBe(184540000n);
    expect(micro('chart.sql.small', 730)).toBe(47450000n);
    expect(micro('aws.vpc.publicIPv4', 2 * 730)).toBe(7300000n);
  });

  it('bills resource hours as they are; only resourceMonth divides by 730', () => {
    expect(micro('chart.pooler', 2 * 730)).toBe(29200000n);
    expect(micro('chart.etl', 10 * 0.5 * 30)).toBe(66000000n);
    expect(micro('chart.batch', 5)).toBe(500000n);
  });

  it('applies the two free allowances once', () => {
    expect(micro('chart.scheduler', 14000000)).toBe(0n);
    expect(micro('chart.scheduler', 14000001)).toBe(1n);
    expect(micro('chart.scheduler', 15000000)).toBe(1000000n);
    expect(micro('chart.auth', 10000)).toBe(0n);
    expect(micro('chart.auth', 10001)).toBe(20000n);
    expect(micro('chart.auth', 12500)).toBe(50000000n);
  });

  it('divides perCount quantities by their size, never per million', () => {
    const withCdn: PricingSnapshot = {
      ...snapshot,
      prices: [
        ...snapshot.prices,
        {
          priceId: 'aws.cloudfront.https',
          unit: '10,000 HTTPS requests',
          basis: { kind: 'perCount', size: 10000 },
          pricingModel: 'OnDemand',
          tiers: [{ from: 0, unitPriceUsd: '0.01' }],
          sourceUrl: 'https://aws.amazon.com/cloudfront/pricing/',
          origin: 'aws_reference',
          sku: 'TEST',
          offerCode: 'AmazonCloudFront',
          offerVersion: 'test',
          gap: 'test',
        },
      ],
    };
    const billed = createPricingProvider(withCdn).bill('aws.cloudfront.https', 26280000);
    expect(billed.ok && billed.units).toBe(2628);
    expect(billed.ok && billed.microUsd).toBe(26280000n);
  });
});

describe('PricingProvider · lookups and edge cases', () => {
  it('returns chart and reference entries with their provenance', () => {
    expect(pricing.price('chart.apigw')).toMatchObject({
      origin: 'organiser_chart',
      chartIds: ['apigw.tier1', 'apigw.tier2'],
      sourceUrl: 'https://aws.amazon.com/api-gateway/pricing/',
      tiers: [
        { from: 0, unitPriceUsd: '1.00' },
        { from: 300, unitPriceUsd: '0.90' },
      ],
    });
    expect(pricing.price('aws.vpc.publicIPv4')).toMatchObject({
      origin: 'aws_reference',
      sku: '4GQUNXTFWVSGPUZK',
      offerCode: 'AmazonVPC',
    });
  });

  it('never prices a missing rate at zero', () => {
    expect(pricing.price('chart.nope')).toEqual({ code: 'E_PRICE_MISSING', item: 'chart.nope' });
    expect(micro('chart.nope', 10)).toBe('E_PRICE_MISSING');
  });

  it('bills zero for zero and refuses negative or non-finite quantities', () => {
    expect(micro('chart.apigw', 0)).toBe(0n);
    expect(micro('chart.apigw', -1)).toBe('E_NUMERIC_RANGE');
    expect(micro('chart.apigw', Number.NaN)).toBe('E_NUMERIC_RANGE');
    expect(() => pricing.extendLine(Number.POSITIVE_INFINITY, '1')).toThrow(NumericRangeError);
  });

  it('treats units below a first tier above zero as missing, never free', () => {
    expect(pricing.walkTiers(5, [{ from: 10, unitPriceUsd: '1' }])).toEqual({
      code: 'E_PRICE_MISSING',
      item: 'tiers',
    });
    expect(pricing.walkTiers(0, [{ from: 10, unitPriceUsd: '1' }])).toBe(0n);
  });

  it('rounds half to even on micro-USD', () => {
    expect(pricing.extendLine(0.0000005, '1')).toBe(0n);
    expect(pricing.extendLine(0.0000015, '1')).toBe(2n);
    expect(pricing.extendLine(0.0000025, '1')).toBe(2n);
    expect(roundHalfEven(7n, 2n)).toBe(4n);
    expect(roundHalfEven(5n, 2n)).toBe(2n);
  });

  it('parses exponent decimals exactly', () => {
    expect(parseDecimal('1e-7')).toEqual({ n: 1n, d: 10000000n });
    expect(parseDecimal('2.5e+3')).toEqual({ n: 2500n, d: 1n });
    expect(() => parseDecimal('-1')).toThrow(NumericRangeError);
  });
});
