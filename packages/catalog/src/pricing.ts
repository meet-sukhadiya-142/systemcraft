import type {
  Bundles,
  CreatePricingProviderFn,
  Issue,
  PriceEntry,
  PriceIssue,
  PricingProvider,
  UnitBasis,
} from '@systemcraft/domain';
import { compare, decimalOfNumber, decimalOfText, microUsdOf, min, subtract } from './decimal.js';

// CONTRACTS §3.2 PricingProvider: the only price arithmetic (A§4.4 errata 2026-12-18). Amounts are bigint micro-USD;
// a missing rate is a PriceIssue, never zero, and an invalid quantity is an E_NUMERIC_RANGE issue. Nothing throws.

function numericRange(message: string): Issue {
  return { code: 'E_NUMERIC_RANGE', severity: 'error', message };
}

function quantityIssue(quantity: number): Issue {
  return numericRange(
    `Quantity ${String(quantity)} is not a finite, non-negative number; it cannot be priced`,
  );
}

export function extendLine(quantity: number, unitPriceUsd: string): bigint | Issue {
  const amount = decimalOfNumber(quantity);
  if (amount === null) {
    return quantityIssue(quantity);
  }
  const price = decimalOfText(unitPriceUsd);
  if (price === null) {
    return numericRange(`Unit price "${unitPriceUsd}" is not a decimal string`);
  }
  return microUsdOf(amount, price);
}

function missingBelowFirstTier(entryFrom: number): PriceIssue {
  return {
    code: 'E_PRICE_MISSING',
    item: `tier below ${String(entryFrom)}`,
    message: `No published rate covers usage below ${String(entryFrom)}; it is never treated as free`,
  };
}

/** Marginal walk: each tier bills min(remaining, next.from − from) units at its rate; the extended lines are summed. */
export function walkTiers(
  quantity: number,
  tiers: PriceEntry['tiers'],
): bigint | PriceIssue | Issue {
  const amount = decimalOfNumber(quantity);
  if (amount === null) {
    return quantityIssue(quantity);
  }
  if (amount.units === 0n) {
    return 0n;
  }
  const sorted = [...tiers].sort((a, b) => a.from - b.from);
  const first = sorted[0];
  const firstFrom = first === undefined ? null : decimalOfNumber(first.from);
  if (first === undefined || firstFrom === null) {
    return numericRange('A price entry has no valid first tier');
  }
  if (firstFrom.units > 0n) {
    return missingBelowFirstTier(first.from);
  }
  let total = 0n;
  for (const [index, tier] of sorted.entries()) {
    const from = decimalOfNumber(tier.from);
    const price = decimalOfText(tier.unitPriceUsd);
    if (from === null || price === null) {
      return numericRange(`Tier ${String(index)} has an invalid bound or rate`);
    }
    if (compare(amount, from) <= 0) {
      break;
    }
    const next = sorted[index + 1];
    const nextFrom = next === undefined ? null : decimalOfNumber(next.from);
    const upper = nextFrom === null ? amount : min(amount, nextFrom);
    total += microUsdOf(subtract(upper, from), price);
  }
  return total;
}

export const createPricingProvider: CreatePricingProviderFn = (
  pricing: Bundles['pricing'],
): PricingProvider => {
  const entries = new Map(pricing.prices.map((entry) => [entry.priceId, entry]));
  return {
    snapshotId: pricing.snapshotId,
    price(priceId) {
      return (
        entries.get(priceId) ?? {
          code: 'E_PRICE_MISSING',
          item: priceId,
          message: `Price ${priceId} is not in pricing snapshot ${pricing.snapshotId}`,
        }
      );
    },
    walkTiers,
    extendLine,
  };
};

/** A bigint amount as a JSON number, only when it is a safe integer (CONTRACTS §3.2 extendLine; else E_NUMERIC_RANGE). */
export function microUsdNumber(amount: bigint): number | Issue {
  if (amount > BigInt(Number.MAX_SAFE_INTEGER) || amount < -BigInt(Number.MAX_SAFE_INTEGER)) {
    return numericRange(`${amount.toString()} micro-USD exceeds the safe integer range`);
  }
  return Number(amount);
}

/** Usage in the entry's unit (A§8.9 unit table): only resourceMonth divides resource-hours by 730. */
export function billingQuantity(basis: UnitBasis, usage: number): number {
  if (basis.kind === 'resourceMonth') {
    return usage / 730;
  }
  return basis.kind === 'perCount' ? usage / basis.size : usage;
}
