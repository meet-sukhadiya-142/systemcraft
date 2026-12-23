import type { PriceEntry, PriceTier, PricingSnapshot, UnitBasis } from '@systemcraft/domain';

// The single price arithmetic in the system (CONTRACTS §3.2, module 02 §2.3). Every amount is an exact
// integer of micro-USD held in a bigint; quantities are read from their shortest round-trip decimal string,
// so every JavaScript engine gives identical results. No Math.* and no floating-point products.

export const HOURS_PER_MONTH = 730;

export type PriceIssue =
  { code: 'E_PRICE_MISSING'; item: string } | { code: 'E_NUMERIC_RANGE'; item: string };

export type Billed =
  | { ok: true; microUsd: bigint; units: number; entry: PriceEntry }
  | { ok: false; issue: PriceIssue };

export interface PricingProvider {
  readonly snapshotId: string;
  readonly retrievedAt: string;
  price(priceId: string): PriceEntry | PriceIssue;
  extendLine(quantity: number, unitPriceUsd: string): bigint;
  walkTiers(quantity: number, tiers: readonly PriceTier[]): bigint | PriceIssue;
  /** Bills a quantity in the basis' base unit (hours, GB or counts) against one price ID. */
  bill(priceId: string, quantity: number): Billed;
}

export class NumericRangeError extends Error {
  readonly code = 'E_NUMERIC_RANGE';
}

// An exact non-negative rational n / d.
interface Ratio {
  n: bigint;
  d: bigint;
}

const pow10 = (k: number): bigint => {
  let value = 1n;
  for (let i = 0; i < k; i += 1) value *= 10n;
  return value;
};

/** Parses a plain or exponent decimal string ("0.09", "1e-7", "2.5e+21") exactly. */
export function parseDecimal(text: string): Ratio {
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new NumericRangeError(`Not a non-negative decimal: "${text}"`);
  const [, whole = '0', fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText) - fraction.length;
  const digits = BigInt(`${whole}${fraction}`);
  return exponent >= 0
    ? { n: digits * pow10(exponent), d: 1n }
    : { n: digits, d: pow10(-exponent) };
}

export function quantityRatio(quantity: number): Ratio {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new NumericRangeError(`Quantity must be a finite number ≥ 0, got ${String(quantity)}`);
  }
  return parseDecimal(String(quantity === 0 ? 0 : quantity));
}

/** n / d rounded half to even; n ≥ 0, d > 0. */
export function roundHalfEven(n: bigint, d: bigint): bigint {
  const q = n / d;
  const twice = 2n * (n % d);
  if (twice > d || (twice === d && q % 2n === 1n)) return q + 1n;
  return q;
}

const MICRO = 1000000n;

function extendRatio(quantity: Ratio, unitPriceUsd: string): bigint {
  const price = parseDecimal(unitPriceUsd);
  return roundHalfEven(quantity.n * price.n * MICRO, quantity.d * price.d);
}

const sub = (a: Ratio, b: Ratio): Ratio => ({ n: a.n * b.d - b.n * a.d, d: a.d * b.d });
const lessThan = (a: Ratio, b: Ratio): boolean => a.n * b.d < b.n * a.d;
const minRatio = (a: Ratio, b: Ratio): Ratio => (lessThan(b, a) ? b : a);
const isPositive = (a: Ratio): boolean => a.n > 0n;

function walkRatio(
  quantity: Ratio,
  tiers: readonly PriceTier[],
  item: string,
): bigint | PriceIssue {
  const sorted = [...tiers].sort((a, b) => a.from - b.from);
  const first = sorted[0];
  if (!first) return { code: 'E_PRICE_MISSING', item };
  if (!isPositive(quantity)) return 0n;
  // Units below the first tier have no price: missing, never free.
  if (first.from > 0) return { code: 'E_PRICE_MISSING', item };
  let total = 0n;
  sorted.forEach((tier, index) => {
    const from = quantityRatio(tier.from);
    const next = sorted[index + 1];
    const above = sub(quantity, from);
    if (!isPositive(above)) return;
    const span = next ? minRatio(above, sub(quantityRatio(next.from), from)) : above;
    total += extendRatio(span, tier.unitPriceUsd);
  });
  return total;
}

/** How many basis units a base quantity is: only resourceMonth divides hours by 730. */
export function basisDivisor(basis: UnitBasis): bigint {
  if (basis.kind === 'resourceMonth') return BigInt(HOURS_PER_MONTH);
  if (basis.kind === 'perCount') return BigInt(basis.size);
  return 1n;
}

export const isPriceIssue = (value: unknown): value is PriceIssue =>
  typeof value === 'object' && value !== null && 'code' in value && 'item' in value;

/** bigint micro-USD → number, refusing anything past Number.MAX_SAFE_INTEGER. */
export function toSafeMicroUsd(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new NumericRangeError(`Amount ${value.toString()} micro-USD is out of the safe range`);
  }
  return Number(value);
}

export function createPricingProvider(snapshot: PricingSnapshot): PricingProvider {
  const byId = new Map(snapshot.prices.map((entry) => [entry.priceId, entry]));
  const price = (priceId: string): PriceEntry | PriceIssue =>
    byId.get(priceId) ?? { code: 'E_PRICE_MISSING', item: priceId };

  return {
    snapshotId: snapshot.snapshotId,
    retrievedAt: snapshot.retrievedAt,
    price,
    extendLine: (quantity, unitPriceUsd) => extendRatio(quantityRatio(quantity), unitPriceUsd),
    walkTiers: (quantity, tiers) => walkRatio(quantityRatio(quantity), tiers, 'tiers'),
    bill(priceId, quantity) {
      const entry = price(priceId);
      if (isPriceIssue(entry)) return { ok: false, issue: entry };
      let base: Ratio;
      try {
        base = quantityRatio(quantity);
      } catch {
        return { ok: false, issue: { code: 'E_NUMERIC_RANGE', item: priceId } };
      }
      const divisor = basisDivisor(entry.basis);
      const units = { n: base.n, d: base.d * divisor };
      const microUsd = walkRatio(units, entry.tiers, priceId);
      if (isPriceIssue(microUsd)) return { ok: false, issue: microUsd };
      return { ok: true, microUsd, units: quantity / Number(divisor), entry };
    },
  };
}
