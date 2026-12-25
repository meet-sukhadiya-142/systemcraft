import { defaultRawBundles, type RawBundles } from '@systemcraft/catalog';
import { describe, expect, it } from 'vitest';
import delivery from '../../../core/catalog/data/delivery.json' with { type: 'json' };
import { checkData } from '../src/suites/data.js';

const raw = defaultRawBundles();
const check = (
  edit: (catalog: RawBundles['catalog']) => RawBundles['catalog'],
  delivered = delivery.delivered,
) => checkData({ raw: { ...raw, catalog: edit(raw.catalog) }, delivered }).failures;

describe('pnpm data:check', () => {
  it('passes on the delivered set', () => {
    expect(checkData({ raw, delivered: delivery.delivered }).failures).toEqual([]);
  });

  it('fails an entry with no source type', () => {
    const failures = check((c) => ({
      ...c,
      capacity: c.capacity.map((e, i) =>
        i === 0 ? ({ ...e, sourceType: undefined } as never) : e,
      ),
    }));
    expect(failures.join('\n')).toMatch(/^load: catalog\.capacity\.0\.sourceType/);
  });

  it('fails an official entry with no URL', () => {
    const failures = check((c) => ({
      ...c,
      capacity: c.capacity.map((e) =>
        e.sourceType === 'official_quota' &&
        e.variant === 'apiGateway.http' &&
        e.dimension === 'requests'
          ? { ...e, sourceUrl: undefined }
          : e,
      ),
    }));
    expect(failures).toEqual(['capacity apiGateway.http: official_quota needs a direct https URL']);
  });

  it('fails a chart-tier latency entry where lfMs + S₀ ≠ baseMs', () => {
    const failures = check((c) => ({
      ...c,
      latency: c.latency.map((e) =>
        e.variant === 'rdbms.postgres' && e.tier === 'sql.small' ? { ...e, lfMs: 2 } : e,
      ),
    }));
    expect(failures).toEqual([
      'latency rdbms.postgres/sql.small: lfMs 2 + S₀ 4 ≠ baseMs 5 (tier sql.small)',
    ]);
  });

  it('checks a variant-level latency entry against every tier', () => {
    const failures = check((c) => ({
      ...c,
      capacity: c.capacity.map((e) =>
        e.variant === 'compute.ec2' && e.tier === 'vm.m7g.large' ? { ...e, value: 400 } : e,
      ),
    }));
    expect(failures).toEqual([
      'latency compute.ec2: lfMs 16 + S₀ 5 ≠ baseMs 20 (tier vm.m7g.large)',
    ]);
  });

  it('fails a delivered entry that is unknown or not selectable', () => {
    const failures = check(
      (c) => ({
        ...c,
        variants: c.variants.map((v) => (v.id === 'cdn.cloudfront' ? { ...v, priority: 'P2' } : v)),
      }),
      ['rdbms.postgres', 'cdn.cloudfront', 'ghost.x'],
    );
    expect(failures).toEqual([
      'delivered cdn.cloudfront: not selectable (Outside the delivery scope (P2))',
      'delivered ghost.x: not in the catalog',
    ]);
  });

  it('fails when the I1 fixture graph cannot be fully priced', () => {
    const pricing = {
      ...raw.pricing,
      prices: raw.pricing.prices.filter((p) => p.priceId !== 'chart.cache.medium'),
    };
    expect(checkData({ raw: { ...raw, pricing }, delivered: delivery.delivered }).failures).toEqual(
      [
        'delivered cache.redis: not selectable (Price missing: chart.cache.medium)',
        'fixture I1: cost unavailable (chart.cache.medium)',
      ],
    );
  });
});
