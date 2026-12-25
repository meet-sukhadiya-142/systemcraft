import aliases from '../data/aliases.json' with { type: 'json' };
import assumptions from '../data/assumptions.json' with { type: 'json' };
import cards from '../data/cards.json' with { type: 'json' };
import capacity from '../data/capacity.json' with { type: 'json' };
import edgeRules from '../data/edge-rules.json' with { type: 'json' };
import families from '../data/families.json' with { type: 'json' };
import latency from '../data/latency.json' with { type: 'json' };
import moves from '../data/moves.json' with { type: 'json' };
import snapshot from '../data/pricing/org-chart-2026-12-18.json' with { type: 'json' };
import swapMatrix from '../data/swap-matrix.json' with { type: 'json' };
import tiers from '../data/tiers.json' with { type: 'json' };
import variants from '../data/variants.json' with { type: 'json' };
import type { RawBundles } from './load.js';

export const VERSION = '0.1.0';
export const CATALOG_VERSION = 'cat-2026-12-24';
export const ASSUMPTIONS_VERSION = 'asm-2026-12-24';

export * from './config-schema.js';
export * from './load.js';
export * from './pricing.js';
export * from './resolve-edge-rule.js';

/**
 * The committed catalog data as one raw input for `loadBundles`. The loader validates the JSON, so the
 * casts here only bridge JSON's widened types.
 */
export function defaultRawBundles(): RawBundles {
  return {
    catalog: {
      version: CATALOG_VERSION,
      families,
      variants,
      tiers,
      capacity,
      latency,
      swapMatrix,
      moves,
      edgeRules,
      variantAliases: aliases.aliases,
    } as unknown as RawBundles['catalog'],
    pricing: snapshot as unknown as RawBundles['pricing'],
    assumptions: { version: ASSUMPTIONS_VERSION, entries: assumptions },
    cardIds: cards.cardIds,
  };
}
