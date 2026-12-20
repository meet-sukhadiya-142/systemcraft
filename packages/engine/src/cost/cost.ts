import { createPricingProvider } from '@systemcraft/catalog';
import type { Bundles, CostResult, PriceIssue } from '@systemcraft/domain';
import type { ResolvedGraph, ResolvedNode } from '../resolve/resolve.js';

// Day 1 cost status. Cost lines, quantities and tiers arrive with E1-D3-01; until then a design with billable meters
// is never given a total. A rate missing from the pinned snapshot makes cost UNAVAILABLE with that price ID (A§8.9:
// never zero, never a partial sum). A design whose meters are all priced is still UNAVAILABLE, with a message saying
// the lines are not computed yet. A design with no billable meter at all costs exactly 0.

/** Price IDs a node bills: excluded meters are skipped; a tiered meter bills only the node's tier. */
export function priceIdsOf(node: ResolvedNode): string[] {
  const excluded = new Set(node.variant.costExclusions.map((exclusion) => exclusion.meterId));
  const tierPrices = new Set(node.tier?.priceIds ?? []);
  const ids = new Set<string>();
  for (const meter of node.variant.meters) {
    if (excluded.has(meter.meterId)) {
      continue;
    }
    const tiered = meter.priceIds.filter((priceId) => tierPrices.has(priceId));
    for (const priceId of tiered.length > 0 ? tiered : meter.priceIds) {
      ids.add(priceId);
    }
  }
  return [...ids].sort();
}

export function costOf(graph: ResolvedGraph, bundles: Bundles): CostResult {
  const provider = createPricingProvider(bundles.pricing);
  let firstPriced: { nodeId: string; priceId: string } | undefined;
  for (const node of graph.nodes.values()) {
    for (const priceId of priceIdsOf(node)) {
      const price = provider.price(priceId);
      if ('code' in price) {
        const reason: PriceIssue = { ...price, nodeId: node.id };
        return { status: 'UNAVAILABLE', reason };
      }
      firstPriced ??= { nodeId: node.id, priceId };
    }
  }
  if (firstPriced !== undefined) {
    return {
      status: 'UNAVAILABLE',
      reason: {
        code: 'E_PRICE_MISSING',
        item: firstPriced.priceId,
        nodeId: firstPriced.nodeId,
        message:
          'Cost lines are not computed by this engine version yet (E1-D3-01); no total is reported',
      },
    };
  }
  return {
    status: 'AVAILABLE',
    totalMicroUsd: 0,
    peakProvisionedMicroUsd: 0,
    byNode: {},
    sharedMicroUsd: 0,
    lines: [],
    snapshot: { id: bundles.pricing.snapshotId, retrievedAt: bundles.pricing.retrievedAt },
  };
}
