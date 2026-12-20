import { describe, expect, it } from 'vitest';
import type { Bundles, PriceEntry } from '@systemcraft/domain';
import { billingQuantity, createPricingProvider, extendLine, walkTiers } from '../src/index.js';

// E1-D1-02 PricingProvider: exact decimal arithmetic, bigint micro-USD, round half-even, missing rates never free.

const apigw: PriceEntry['tiers'] = [
  { from: 0, unitPriceUsd: '1.00' },
  { from: 300, unitPriceUsd: '0.90' },
];
const scheduler: PriceEntry['tiers'] = [
  { from: 0, unitPriceUsd: '0' },
  { from: 14, unitPriceUsd: '1.00' },
];
const auth: PriceEntry['tiers'] = [
  { from: 0, unitPriceUsd: '0' },
  { from: 10000, unitPriceUsd: '0.02' },
];

describe('extendLine', () => {
  it('prices chart lines as price × quantity (A§5.15)', () => {
    expect(extendLine(4, '72.08')).toBe(288_320_000n);
    expect(extendLine(100, '0.12')).toBe(12_000_000n);
    expect(extendLine(1460, '0.005')).toBe(7_300_000n);
  });

  it('rounds I1 egress half-even: 4,010.009765625 GB × $0.09 = 360,900,879 micro-USD', () => {
    expect(extendLine(4010.009765625, '0.09')).toBe(360_900_879n);
  });

  it('rounds exact halves to the even micro-dollar', () => {
    expect(extendLine(0.5, '0.000001')).toBe(0n);
    expect(extendLine(1.5, '0.000001')).toBe(2n);
    expect(extendLine(2.5, '0.000001')).toBe(2n);
  });

  it('bills zero quantity as zero and rejects negative or non-finite quantities with E_NUMERIC_RANGE', () => {
    expect(extendLine(0, '72.08')).toBe(0n);
    for (const quantity of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(extendLine(quantity, '1.00')).toMatchObject({
        code: 'E_NUMERIC_RANGE',
        severity: 'error',
      });
    }
  });

  it('reads quantities in exponent notation exactly (shortest round-trip form)', () => {
    expect(extendLine(1e-7, '10')).toBe(1n);
    expect(extendLine(1e21, '0.000001')).toBe(1_000_000_000_000_000_000_000n);
  });
});

describe('walkTiers', () => {
  it('2,628,000,000 HTTP requests cost $2,395.20 exactly (300 M × $1.00/M + 2,328 M × $0.90/M)', () => {
    expect(
      walkTiers(billingQuantity({ kind: 'perCount', size: 1000000 }, 2_628_000_000), apigw),
    ).toBe(2_395_200_000n);
  });

  it('chart.scheduler: the first 14 million runs are free, then $1.00 per million', () => {
    expect(walkTiers(14, scheduler)).toBe(0n);
    expect(
      walkTiers(billingQuantity({ kind: 'perCount', size: 1000000 }, 14_000_001), scheduler),
    ).toBe(1n);
    expect(walkTiers(15, scheduler)).toBe(1_000_000n);
  });

  it('chart.auth: the first 10,000 monthly active users are free, then $0.02 each', () => {
    expect(walkTiers(10000, auth)).toBe(0n);
    expect(walkTiers(10001, auth)).toBe(20_000n);
    expect(walkTiers(12500, auth)).toBe(50_000_000n);
  });

  it('treats usage below a first tier that starts above 0 as a missing price, never free', () => {
    expect(walkTiers(5, [{ from: 1, unitPriceUsd: '1.00' }])).toMatchObject({
      code: 'E_PRICE_MISSING',
    });
    expect(walkTiers(0, [{ from: 1, unitPriceUsd: '1.00' }])).toBe(0n);
  });

  it('rejects a negative quantity with E_NUMERIC_RANGE', () => {
    expect(walkTiers(-1, apigw)).toMatchObject({ code: 'E_NUMERIC_RANGE' });
  });
});

describe('billingQuantity converts usage by the entry basis; only resourceMonth divides hours by 730', () => {
  it('2,920 replica-hours of compute.medium = 4 instance-months = 288,320,000', () => {
    expect(extendLine(billingQuantity({ kind: 'resourceMonth' }, 2920), '72.08')).toBe(
      288_320_000n,
    );
  });

  it('pooler for a 2-vCPU database over a month = 2 × 730 vCPU-hours × $0.02 = 29,200,000', () => {
    expect(extendLine(billingQuantity({ kind: 'resourceHour' }, 2 * 730), '0.02')).toBe(
      29_200_000n,
    );
  });

  it('etl 10 DPUs × 0.5 h × 30 runs × $0.44 = 66,000,000; 5 batch instance-hours × $0.10 = 500,000', () => {
    expect(extendLine(billingQuantity({ kind: 'resourceHour' }, 10 * 0.5 * 30), '0.44')).toBe(
      66_000_000n,
    );
    expect(extendLine(billingQuantity({ kind: 'resourceHour' }, 5), '0.10')).toBe(500_000n);
  });

  it('a perCount entry of size 10,000 bills 26,280,000 CloudFront requests as 2,628 units', () => {
    expect(billingQuantity({ kind: 'perCount', size: 10000 }, 26_280_000)).toBe(2628);
    expect(billingQuantity({ kind: 'perCount', size: 1000000 }, 2_628_000_000)).toBe(2628);
  });

  it('GB and GB-month quantities are billed as they are', () => {
    expect(billingQuantity({ kind: 'gb' }, 4010.009765625)).toBe(4010.009765625);
    expect(billingQuantity({ kind: 'gbMonth' }, 100)).toBe(100);
  });
});

describe('createPricingProvider', () => {
  const entry: PriceEntry = {
    priceId: 'chart.apigw',
    origin: 'organiser_chart',
    chartIds: ['apigw.tier1', 'apigw.tier2'],
    unit: '1M requests',
    basis: { kind: 'perCount', size: 1000000 },
    pricingModel: 'OnDemand',
    tiers: apigw,
    sourceUrl: 'https://aws.amazon.com/api-gateway/pricing/',
  };
  const pricing: Bundles['pricing'] = {
    snapshotId: 'snap-test',
    provider: 'aws',
    region: 'us-east-1',
    currency: 'USD',
    retrievedAt: '2026-12-18',
    effectiveDate: '2026-12-18',
    sources: [],
    prices: [entry],
    digest: '0'.repeat(64),
  };

  it('returns the pinned entry with its chart rows', () => {
    const provider = createPricingProvider(pricing);
    expect(provider.snapshotId).toBe('snap-test');
    expect(provider.price('chart.apigw')).toEqual(entry);
  });

  it('returns E_PRICE_MISSING for an unknown price ID, never a zero rate', () => {
    expect(createPricingProvider(pricing).price('chart.nope')).toMatchObject({
      code: 'E_PRICE_MISSING',
      item: 'chart.nope',
    });
  });
});
