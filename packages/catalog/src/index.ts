// @systemcraft/catalog (E1): catalog loading, the one PricingProvider and the one edge-rule resolver (CONTRACTS §3.2).
// The committed data is a separate entry, `@systemcraft/catalog/data`.
export const VERSION = '0.1.0';

export { loadBundles } from './load.js';
export {
  billingQuantity,
  createPricingProvider,
  extendLine,
  microUsdNumber,
  walkTiers,
} from './pricing.js';
export { firstMatchingRule, matchesVariantGlob, resolveEdgeRule } from './resolve-edge-rule.js';
export { PriceMap, PriceMapEntry } from './schemas.js';
