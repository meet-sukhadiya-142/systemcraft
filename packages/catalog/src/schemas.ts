import { z } from 'zod';
import { HttpUrl, UnitBasis } from '@systemcraft/domain';

// Catalog-internal file shapes only; every shared catalog type is a @systemcraft/domain schema (CONTRACTS §3.2).

/**
 * `data/price-map.json` (E1-D1-02): how each price ID the meters and tiers name is sourced, so E4's
 * tools/pricing-snapshot can build the snapshot (DEV-4 E4-D2-01). Chart rows first; AWS reference only for gaps.
 */
export const PriceMapEntry = z.discriminatedUnion('origin', [
  z.strictObject({
    origin: z.literal('organiser_chart'),
    chartIds: z.tuple([z.string().min(1)], z.string().min(1)),
    unit: z.string().min(1),
    basis: UnitBasis,
    sourceUrl: HttpUrl,
  }),
  z.strictObject({
    origin: z.literal('aws_reference'),
    offerCode: z.string().min(1),
    filters: z.record(z.string(), z.string()),
    unit: z.string().min(1),
    basis: UnitBasis,
    sourceUrl: HttpUrl,
    gap: z.string().min(1),
  }),
]);
export type PriceMapEntry = z.infer<typeof PriceMapEntry>;

export const PriceMap = z.record(z.string().min(1), PriceMapEntry);
export type PriceMap = z.infer<typeof PriceMap>;
