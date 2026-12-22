import {
  canonicalJson,
  pricingSnapshotSchema,
  sha256Hex,
  type PriceEntry,
  type PriceTier,
  type PricingSnapshot,
  type UnitBasis,
} from '@systemcraft/domain';
import { basisFor, parseChart, type ChartRow } from './chart.js';

// How chart rows become price entries (core/catalog/data/price-map.json).
export interface PriceMap {
  sourceUrlByPrefix: Record<string, string>;
  merged: Record<string, string[]>;
  freeAllowances: Record<string, { from: number; reason: string }>;
  tierStarts: Record<string, number>;
}

// Official AWS prices for chart gaps, recorded by hand (pricing/aws-reference-*.json).
export interface ReferenceRecord {
  retrievedAt: string;
  offers: { offerCode: string; version: string; url: string }[];
  prices: {
    priceId: string;
    unit: string;
    basis: UnitBasis;
    tiers: PriceTier[];
    sourceUrl: string;
    sku: string;
    offerCode: string;
    offerVersion: string;
    gap: string;
  }[];
}

export interface SnapshotInput {
  snapshotId: string;
  effectiveDate: string;
  chartUrl: string;
  chartTsv: string;
  priceMap: PriceMap;
  reference: ReferenceRecord;
}

const prefixOf = (chartId: string): string => chartId.split('.')[0] ?? chartId;

function chartEntry(priceId: string, rows: ChartRow[], map: PriceMap): PriceEntry {
  const [first, ...rest] = rows;
  if (!first) throw new Error(`${priceId}: no chart rows`);
  for (const row of rest) {
    if (row.per !== first.per) throw new Error(`${priceId}: merged rows differ in unit`);
  }
  const sourceUrl = map.sourceUrlByPrefix[prefixOf(first.chartId)];
  if (!sourceUrl) throw new Error(`${priceId}: no official source URL for "${first.chartId}"`);

  const tiers: PriceTier[] = rows.map((row, index) => {
    const from = index === 0 ? 0 : map.tierStarts[row.chartId];
    if (from === undefined) throw new Error(`${row.chartId}: merged tier needs a start`);
    return { from, unitPriceUsd: row.usd };
  });
  const allowance = map.freeAllowances[priceId];
  const priced: [PriceTier, ...PriceTier[]] = allowance
    ? [
        { from: 0, unitPriceUsd: '0' },
        ...tiers.map((tier, index) => ({
          ...tier,
          from: index === 0 ? allowance.from : tier.from,
        })),
      ]
    : [tiers[0] as PriceTier, ...tiers.slice(1)];

  return {
    priceId,
    unit: first.per,
    basis: basisFor(first.per),
    pricingModel: 'OnDemand',
    tiers: priced,
    sourceUrl,
    origin: 'organiser_chart',
    chartIds: [first.chartId, ...rest.map((row) => row.chartId)],
  };
}

// Deterministic: the same inputs always give byte-identical snapshot JSON.
export function buildSnapshot(input: SnapshotInput): PricingSnapshot {
  const rows = parseChart(input.chartTsv);
  const byId = new Map(rows.map((row) => [row.chartId, row]));
  const mergedInto = new Map<string, string>();
  for (const [priceId, chartIds] of Object.entries(input.priceMap.merged)) {
    for (const chartId of chartIds) {
      if (!byId.has(chartId)) throw new Error(`${priceId}: unknown chart row "${chartId}"`);
      mergedInto.set(chartId, priceId);
    }
  }

  const groups = new Map<string, ChartRow[]>();
  for (const row of rows) {
    const priceId = mergedInto.get(row.chartId) ?? `chart.${row.chartId}`;
    groups.set(priceId, [...(groups.get(priceId) ?? []), row]);
  }
  for (const priceId of Object.keys(input.priceMap.freeAllowances)) {
    if (!groups.has(priceId)) throw new Error(`Free allowance for unknown price "${priceId}"`);
  }

  const chartPrices = [...groups].map(([priceId, group]) =>
    chartEntry(priceId, group, input.priceMap),
  );
  const referencePrices: PriceEntry[] = input.reference.prices.map((price) => ({
    priceId: price.priceId,
    unit: price.unit,
    basis: price.basis,
    pricingModel: 'OnDemand',
    tiers: price.tiers as [PriceTier, ...PriceTier[]],
    sourceUrl: price.sourceUrl,
    origin: 'aws_reference',
    sku: price.sku,
    offerCode: price.offerCode,
    offerVersion: price.offerVersion,
    gap: price.gap,
  }));

  const prices = [...chartPrices, ...referencePrices].sort((a, b) =>
    a.priceId < b.priceId ? -1 : a.priceId > b.priceId ? 1 : 0,
  );
  const ids = new Set<string>();
  for (const price of prices) {
    if (ids.has(price.priceId)) throw new Error(`Duplicate price "${price.priceId}"`);
    ids.add(price.priceId);
  }

  const referenceDigest = sha256Hex(canonicalJson(input.reference));
  return pricingSnapshotSchema.parse({
    snapshotId: input.snapshotId,
    provider: 'aws',
    region: 'us-east-1',
    currency: 'USD',
    retrievedAt: input.effectiveDate,
    effectiveDate: input.effectiveDate,
    sources: [
      {
        kind: 'organiser_chart',
        offerCode: 'organiser-chart',
        version: input.effectiveDate,
        url: input.chartUrl,
        sha256: sha256Hex(input.chartTsv),
      },
      ...input.reference.offers.map((offer) => ({
        kind: 'aws_offer' as const,
        offerCode: offer.offerCode,
        version: offer.version,
        url: offer.url,
        sha256: referenceDigest,
      })),
    ],
    prices,
  });
}
