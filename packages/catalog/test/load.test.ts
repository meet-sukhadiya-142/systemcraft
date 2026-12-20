import { describe, expect, it } from 'vitest';
import { CatalogBundle, canonicalJson, sha256Hex, type PriceEntry } from '@systemcraft/domain';
import { catalogData, priceMap } from '../src/data.js';
import { loadBundles } from '../src/index.js';

// E1-D1-02 loadBundles: validation, recomputed digests, the derived selectable flag and palette prices, and the D1
// data checks (labelled stubs, chart registries, latency identities, price-map coverage).

const loaded = loadBundles({ ...catalogData, cards: [] });
if (!loaded.ok) {
  throw new Error(JSON.stringify(loaded.issues));
}
const { bundles } = loaded;

describe('loadBundles', () => {
  it('validates the committed data and recomputes each digest over canonical JSON', () => {
    const { digest, ...body } = bundles.catalog;
    expect(digest).toBe(sha256Hex(canonicalJson(body)));
    expect(CatalogBundle.safeParse(bundles.catalog).success).toBe(true);
    const { digest: pricingDigest, ...pricing } = bundles.pricing;
    expect(pricingDigest).toBe(sha256Hex(canonicalJson(pricing)));
  });

  it('ships the 13 P0 palette items as labelled fixture stubs (finding 30), one per family', () => {
    expect(bundles.catalog.variants).toHaveLength(13);
    expect(
      bundles.catalog.variants.every(
        (variant) => variant.fixture === true && variant.priority === 'P0',
      ),
    ).toBe(true);
    expect(new Set(bundles.catalog.variants.map((variant) => variant.family)).size).toBe(13);
    expect(bundles.catalog.families.map((family) => family.id)).toEqual(
      bundles.catalog.variants.map((variant) => variant.family),
    );
  });

  it('marks nothing selectable on Day 1: no family cards and no prices yet', () => {
    expect(loaded.selectable).toEqual([]);
  });

  it('marks a variant selectable once its card, prices and registries are complete', () => {
    const lbPrices: PriceEntry[] = ['small', 'medium', 'large'].map((size) => ({
      priceId: `chart.lb.${size}`,
      origin: 'organiser_chart',
      chartIds: [`lb.${size}`],
      unit: 'instance-month',
      basis: { kind: 'resourceMonth' },
      pricingModel: 'OnDemand',
      tiers: [{ from: 0, unitPriceUsd: '45.63' }],
      sourceUrl: 'https://aws.amazon.com/elasticloadbalancing/pricing/',
    }));
    const ipv4: PriceEntry = {
      priceId: 'aws.vpc.publicIPv4',
      origin: 'aws_reference',
      sku: '4GQUNXTFWVSGPUZK',
      offerCode: 'AmazonVPC',
      offerVersion: '20261214171413',
      gap: 'Public IPv4 addresses are not in the chart',
      unit: 'Hrs',
      basis: { kind: 'resourceHour' },
      pricingModel: 'OnDemand',
      tiers: [{ from: 0, unitPriceUsd: '0.005' }],
      sourceUrl: 'https://aws.amazon.com/vpc/pricing/',
    };
    const result = loadBundles({
      ...catalogData,
      pricing: { ...(catalogData.pricing as object), prices: [...lbPrices, ipv4] },
      cards: [{ cardId: 'card.loadBalancer', variants: ['loadBalancer.alb'] }],
    });
    expect(result.ok && result.selectable).toEqual(['loadBalancer.alb']);
    const row = result.ok
      ? result.palettePrices.find((price) => price.variant === 'loadBalancer.alb')
      : undefined;
    expect(row).toMatchObject({ tier: 'lb.small', monthlyMicroUsd: 45_630_000 });
  });

  it('gives every metered palette variant a price row: null with the missing IDs, or usage-priced', () => {
    const rows = new Map(loaded.palettePrices.map((row) => [row.variant, row]));
    expect(rows.get('rdbms.postgres')).toMatchObject({
      tier: 'sql.small',
      monthlyMicroUsd: null,
      missingPriceIds: ['chart.sql.small'],
    });
    expect(rows.get('apiGateway.http')).toMatchObject({ tier: null, monthlyMicroUsd: null });
    expect(rows.get('apiGateway.http')?.missingPriceIds).toBeUndefined();
    expect(rows.has('client.web')).toBe(false);
  });

  it('rejects malformed data with bundle issues instead of throwing', () => {
    const result = loadBundles({ ...catalogData, catalog: { version: 'x' }, cards: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0]).toMatchObject({ code: 'E_BUNDLE_MISSING', severity: 'error' });
    }
  });

  it('rejects a reference to an unknown tier or variant', () => {
    const catalog = catalogData.catalog as { tiers: unknown[] };
    const result = loadBundles({
      ...catalogData,
      catalog: {
        ...catalog,
        tiers: [...catalog.tiers, { id: 'x.small', variant: 'nope.nope', priceIds: [] }],
      },
      cards: [],
    });
    expect(result.ok).toBe(false);
  });
});

describe('Day 1 catalog data checks', () => {
  it('every variant has a latency entry and every non-source variant a capacity entry', () => {
    for (const variant of bundles.catalog.variants) {
      expect(bundles.catalog.latency.some((entry) => entry.variant === variant.id)).toBe(true);
      if (variant.archetype !== 'source') {
        expect(bundles.catalog.capacity.some((entry) => entry.variant === variant.id)).toBe(true);
      }
    }
  });

  it('L_f is never negative, and an idle chart server pool shows exactly its chart latency (lfMs + S₀ = baseMs)', () => {
    for (const entry of bundles.catalog.latency) {
      expect(entry.lfMs).toBeGreaterThanOrEqual(0);
      if (
        entry.model === 'mmc' &&
        entry.baseMs !== undefined &&
        entry.serviceFrom !== 'durationMs'
      ) {
        const tier = bundles.catalog.tiers.find(
          (candidate) => candidate.variant === entry.variant && candidate.id === entry.tier,
        );
        const capacity = bundles.catalog.capacity.find(
          (candidate) =>
            candidate.variant === entry.variant &&
            candidate.tier === entry.tier &&
            candidate.dimension === entry.serviceFrom,
        );
        const servers = tier?.vcpu ?? 1;
        const serviceMs = (1000 * servers) / (capacity?.value ?? Number.NaN);
        expect(entry.lfMs + serviceMs).toBeCloseTo(entry.baseMs, 12);
      }
      if (entry.model === 'delay' && entry.baseMs !== undefined) {
        expect(entry.lfMs).toBe(entry.baseMs);
      }
    }
  });

  it('maps every price ID a meter or tier names in price-map.json', () => {
    const ids = new Set([
      ...bundles.catalog.variants.flatMap((variant) =>
        variant.meters.flatMap((meter) => meter.priceIds),
      ),
      ...bundles.catalog.tiers.flatMap((tier) => tier.priceIds),
    ]);
    for (const id of ids) {
      expect(priceMap[id], id).toBeDefined();
    }
  });

  it('keeps the 52 ordered edge rules and the 20-move library', () => {
    expect(bundles.catalog.edgeRules).toHaveLength(52);
    expect(bundles.catalog.moves).toHaveLength(20);
  });
});
