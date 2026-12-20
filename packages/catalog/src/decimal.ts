// Exact decimal arithmetic for prices (A§8.2, A§8.9): a value is an integer numerator and a power-of-ten scale, so no
// binary rounding enters a cost line. Quantities enter as ECMAScript's shortest round-trip decimal string, which every
// JavaScript engine produces identically; `**` and Math.pow are banned here, so powers of ten are loops.

export type Decimal = { readonly units: bigint; readonly scale: number };

const NUMBER_TEXT = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;
const DECIMAL_TEXT = /^(\d+)(?:\.(\d+))?$/;

export function pow10(exponent: number): bigint {
  let result = 1n;
  for (let i = 0; i < exponent; i += 1) {
    result *= 10n;
  }
  return result;
}

function fromParts(integer: string, fraction: string, exponent: number): Decimal {
  const units = BigInt(`${integer}${fraction}`);
  const scale = fraction.length - exponent;
  return scale >= 0 ? { units, scale } : { units: units * pow10(-scale), scale: 0 };
}

/** A finite, non-negative number as an exact decimal (null for NaN, ±Infinity or a negative value). */
export function decimalOfNumber(value: number): Decimal | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  const match = NUMBER_TEXT.exec(String(value));
  if (match === null) {
    return null;
  }
  const [, integer = '0', fraction = '', exponent = '0'] = match;
  return fromParts(integer, fraction, Number(exponent));
}

/** A published unit price such as "0.0000010000" (CONTRACTS §2 DecimalString). */
export function decimalOfText(text: string): Decimal | null {
  const match = DECIMAL_TEXT.exec(text);
  if (match === null) {
    return null;
  }
  const [, integer = '0', fraction = ''] = match;
  return fromParts(integer, fraction, 0);
}

export function rescale(value: Decimal, scale: number): bigint {
  return value.units * pow10(scale - value.scale);
}

export function compare(a: Decimal, b: Decimal): number {
  const scale = Math.max(a.scale, b.scale);
  const left = rescale(a, scale);
  const right = rescale(b, scale);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function subtract(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return { units: rescale(a, scale) - rescale(b, scale), scale };
}

export function min(a: Decimal, b: Decimal): Decimal {
  return compare(a, b) <= 0 ? a : b;
}

/** round_half_even(numerator ÷ denominator) for numerator ≥ 0 and denominator > 0. */
export function divideHalfEven(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const twice = (numerator % denominator) * 2n;
  if (twice > denominator || (twice === denominator && quotient % 2n === 1n)) {
    return quotient + 1n;
  }
  return quotient;
}

/** quantity × unit price in micro-USD, rounded half-even once (CONTRACTS §3.2 cost.line). */
export function microUsdOf(quantity: Decimal, unitPrice: Decimal): bigint {
  return divideHalfEven(
    quantity.units * unitPrice.units * 1_000_000n,
    pow10(quantity.scale + unitPrice.scale),
  );
}
