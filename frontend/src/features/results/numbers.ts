// Display formatting for engine values in the results panels. Money goes through MoneyLink only.

const two = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const upTo2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const upTo4 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

/** Latency to two decimals ("40.45 ms"); `unstable` and other markers pass through. */
export const ms2 = (value: number | string): string =>
  typeof value === 'number' ? `${two.format(value)} ms` : String(value);

/** A billed quantity: grouped, at most two decimals, small values with three significant digits. */
export const quantity = (value: number): string =>
  value !== 0 && Math.abs(value) < 0.01 ? value.toPrecision(3) : upTo2.format(value);

/** Any engine number for the inspector: grouped, up to four decimals. */
export const plain = (value: number | string): string =>
  typeof value === 'number' ? upTo4.format(value) : value;

export const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
