import {
  basisDivisor,
  createPricingProvider,
  HOURS_PER_MONTH,
  quantityRatio,
  toSafeMicroUsd,
} from '@systemcraft/catalog';
import type {
  Bundles,
  CostLine,
  CostResult,
  MeterDef,
  PriceEntry,
  PriceRef,
  Regime,
} from '@systemcraft/domain';
import type { Derivations } from './derive.js';
import type { Model, Propagation, RNode } from './model.js';
import { fmt } from './numeric.js';

// Cost (module 03 ENG-11, A§8.9): per node and meter, a quantity in the price's base unit (hours, GB, GB-month
// or counts); usage is aggregated per price ID, billed once through the PricingProvider (tiers walk at the
// account level), then allocated back to nodes by exact usage share. Every amount is integer micro-USD.

const GIB_KB = 1048576;

interface Usage {
  node: RNode;
  meter: MeterDef;
  priceId: string;
  quantity: number;
  item: string;
}

const num = (node: RNode, key: string, fallback: number): number => {
  const value = node.config[key];
  return typeof value === 'number' ? value : fallback;
};

function pickPrice(node: RNode, meter: MeterDef): string | undefined {
  if (meter.priceIds.length === 1) return meter.priceIds[0];
  const tierPrices = node.tier?.priceIds ?? [];
  return meter.priceIds.find((id) => tierPrices.includes(id)) ?? meter.priceIds[0];
}

function meterUsage(
  model: Model,
  node: RNode,
  meter: MeterDef,
  regimes: ReadonlyMap<Regime, Propagation>,
  seconds: ReadonlyMap<Regime, number>,
  payloadKB: number,
): { quantity: number; item: string } {
  const integrate = (rate: (p: Propagation) => number): number => {
    let total = 0;
    for (const [regime, prop] of regimes) total += rate(prop) * (seconds.get(regime) ?? 0);
    return total;
  };
  const billing = node.deployment?.billingFactor;
  switch (meter.quantityFormulaId) {
    case 'cost.requestsTiered':
      return {
        item: 'Requests',
        quantity: integrate((p) =>
          (model.in.get(node.id) ?? []).reduce((sum, e) => {
            const f = p.edges.get(e.id);
            return sum + ((f?.read ?? 0) + (f?.write ?? 0)) * Math.ceil(e.payloadKB / 512);
          }, 0),
        ),
      };
    case 'cost.tierInstance': {
      const count = node.archetype === 'pool.instances' ? num(node, 'replicas', 1) : 1;
      const factor = billing?.instance ?? 1;
      const deployment = node.deployment ? `, ${node.deployment.deployment}` : '';
      return {
        item: `${node.tier?.id ?? 'Instance'} × ${count}${deployment}`,
        quantity: HOURS_PER_MONTH * count * factor,
      };
    }
    case 'cost.ipv4Hours':
      return {
        item: 'Public IPv4 addresses',
        quantity:
          node.config['scheme'] === 'internal'
            ? 0
            : num(node, 'publicIPv4Count', 0) * HOURS_PER_MONTH,
      };
    case 'cost.storage':
      return { item: 'Storage', quantity: num(node, 'storageGB', 0) * (billing?.storage ?? 1) };
    case 'cost.replicas':
      return { item: 'Read replicas', quantity: num(node, 'readReplicas', 0) * HOURS_PER_MONTH };
    case 'cost.cacheNodes': {
      const nodes = num(node, 'shards', 1) * (1 + num(node, 'replicasPerShard', 0));
      return {
        item: `${node.tier?.id ?? 'Cache'} nodes × ${nodes}`,
        quantity: nodes * HOURS_PER_MONTH,
      };
    }
    case 'cost.egress': {
      const share = model.assumption('egress.share', 1);
      return {
        item: 'Internet egress',
        quantity: (integrate((p) => p.seeds.get(node.id)?.read ?? 0) * payloadKB * share) / GIB_KB,
      };
    }
    default:
      return { item: meter.meterId, quantity: 0 };
  }
}

function priceRefs(
  entry: PriceEntry,
  units: number,
  region: string,
  retrievedAt: string,
): [PriceRef, ...PriceRef[]] {
  const tiers = [...entry.tiers].sort((a, b) => a.from - b.from);
  const refs = tiers
    .filter((tier, index) => index === 0 || units > tier.from)
    .map((tier, index): PriceRef => {
      const base = {
        priceId: entry.priceId,
        unitPriceUsd: tier.unitPriceUsd,
        unit: entry.unit,
        region,
        pricingModel: entry.pricingModel,
        sourceUrl: entry.sourceUrl,
        retrievedAt,
      };
      return entry.origin === 'organiser_chart'
        ? {
            ...base,
            origin: 'organiser_chart',
            chartId:
              entry.chartIds[Math.min(index, entry.chartIds.length - 1)] ?? entry.chartIds[0],
          }
        : { ...base, origin: 'aws_reference', sku: entry.sku };
    });
  return refs as [PriceRef, ...PriceRef[]];
}

function tierWalkText(entry: PriceEntry, units: number): string {
  const tiers = [...entry.tiers].sort((a, b) => a.from - b.from);
  const parts: string[] = [];
  tiers.forEach((tier, index) => {
    const next = tiers[index + 1];
    const span = Math.min(units, next ? next.from : units) - tier.from;
    if (span > 0 || index === 0) parts.push(`${fmt(Math.max(span, 0))} × $${tier.unitPriceUsd}`);
  });
  return parts.join(' + ');
}

const usd = (micro: bigint): string => {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / 1000000n;
  const cents = (abs % 1000000n).toString().padStart(6, '0');
  return `${negative ? '−' : ''}$${whole.toString()}.${cents}`;
};

export interface CostOutcome {
  cost: CostResult;
  totalMicro?: bigint;
}

export function computeCost(
  model: Model,
  bundles: Bundles,
  regimes: ReadonlyMap<Regime, Propagation>,
  seconds: ReadonlyMap<Regime, number>,
  payloadKB: number,
  region: string,
  derivations: Derivations,
): CostOutcome {
  const provider = createPricingProvider(bundles.pricing);
  const usages: Usage[] = [];
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    if (!node) continue;
    for (const meter of node.variant.meters) {
      const priceId = pickPrice(node, meter);
      const { quantity, item } = meterUsage(model, node, meter, regimes, seconds, payloadKB);
      if (!(quantity > 0)) continue;
      if (priceId === undefined || 'code' in provider.price(priceId)) {
        const missing = priceId ?? meter.meterId;
        return {
          cost: {
            status: 'UNAVAILABLE',
            reason: {
              code: 'E_PRICE_MISSING',
              item: missing,
              nodeId: id,
              message: `No price for ${missing} (${node.spec.label}); the cost is unavailable, never $0`,
            },
          },
        };
      }
      usages.push({ node, meter, priceId, quantity, item });
    }
  }

  const allocated = new Map<Usage, bigint>();
  const accountUnits = new Map<string, number>();
  const byPrice = new Map<string, Usage[]>();
  for (const usage of usages)
    byPrice.set(usage.priceId, [...(byPrice.get(usage.priceId) ?? []), usage]);
  for (const [priceId, group] of byPrice) {
    const total = group.reduce((sum, u) => sum + u.quantity, 0);
    const billed = provider.bill(priceId, total);
    if (!billed.ok) {
      return {
        cost: {
          status: 'UNAVAILABLE',
          reason: {
            code: 'E_PRICE_MISSING',
            item: priceId,
            nodeId: group[0]?.node.id,
            message: `Price ${priceId} could not be applied (${billed.issue.code})`,
          },
        },
      };
    }
    accountUnits.set(priceId, billed.units);
    // Exact shares: amount_i = ⌊total × q_i ÷ Q⌋, residual micro-USD to nodes in ID order.
    const ratios = group.map((u) => quantityRatio(u.quantity));
    const denominator = ratios.reduce((d, r) => d * r.d, 1n);
    const scaled = ratios.map((r) => (r.n * denominator) / r.d);
    const sum = scaled.reduce((a, b) => a + b, 0n);
    let given = 0n;
    group.forEach((u, i) => {
      const share = sum > 0n ? (billed.microUsd * (scaled[i] ?? 0n)) / sum : 0n;
      allocated.set(u, share);
      given += share;
    });
    let residual = billed.microUsd - given;
    for (let i = 0; residual > 0n; i = (i + 1) % group.length) {
      const u = group[i];
      if (!u) break;
      allocated.set(u, (allocated.get(u) ?? 0n) + 1n);
      residual -= 1n;
    }
  }

  const lines: CostLine[] = [];
  const byNode: Record<string, number> = {};
  let total = 0n;
  for (const usage of usages) {
    const entry = provider.price(usage.priceId) as PriceEntry;
    const micro = allocated.get(usage) ?? 0n;
    const divisor = Number(basisDivisor(entry.basis));
    const units = usage.quantity / divisor;
    const account = accountUnits.get(usage.priceId) ?? units;
    const shared = (byPrice.get(usage.priceId)?.length ?? 1) > 1;
    const walk = tierWalkText(entry, account);
    const derivation = `${fmt(units)} ${entry.unit}${shared ? ` (share of ${fmt(account)} account-wide: ${walk})` : `: ${walk}`} = ${usd(micro)}`;
    const index = lines.length;
    lines.push({
      nodeId: usage.node.id,
      item: usage.item,
      elasticity: usage.node.variant.elasticity,
      quantity: units,
      unit: entry.unit,
      microUsd: toSafeMicroUsd(micro),
      priceRefs: priceRefs(entry, account, region, bundles.pricing.retrievedAt),
      derivation,
    });
    derivations.add(
      `/cost/lines/${index}/microUsd`,
      usage.meter.quantityFormulaId === 'cost.egress' ? 'cost.egress' : 'cost.line',
      derivation,
      { quantity: units, unit: entry.unit, priceId: usage.priceId, accountQuantity: account },
      toSafeMicroUsd(micro),
    );
    byNode[usage.node.id] = (byNode[usage.node.id] ?? 0) + toSafeMicroUsd(micro);
    total += micro;
  }
  const totalMicroUsd = toSafeMicroUsd(total);
  derivations.add(
    '/cost/totalMicroUsd',
    'cost.tiers',
    `Σ ${lines.length} cost lines = ${usd(total)}`,
    { lines: lines.length },
    totalMicroUsd,
  );

  return {
    totalMicro: total,
    cost: {
      status: 'AVAILABLE',
      totalMicroUsd,
      peakProvisionedMicroUsd: totalMicroUsd,
      byNode,
      sharedMicroUsd: 0,
      lines,
      snapshot: { id: bundles.pricing.snapshotId, retrievedAt: bundles.pricing.retrievedAt },
    },
  };
}

export { usd };
