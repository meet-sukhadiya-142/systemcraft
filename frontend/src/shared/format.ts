// Display formatting. Money is integer micro-USD end to end; it becomes dollars only here.

const usd2 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const usd0 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const usd = (micro: number): string => usd2.format(micro / 1_000_000);
export const usdShort = (micro: number): string => {
  const dollars = micro / 1_000_000;
  return dollars >= 1000 ? usd0.format(dollars) : usd2.format(dollars);
};
/** Canvas-sized money: `$288`, `$2.4k`, `$12k`. The exact figure is always one click away. */
export const usdCompact = (micro: number): string => {
  const dollars = micro / 1_000_000;
  if (dollars < 1000) return usd0.format(dollars);
  const k = dollars / 1000;
  return `$${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : int.format(k)}k`;
};
export const usdWhole = (dollars: number): string => usd0.format(dollars);
/** Palette-sized money: whole dollars from $100, cents below. */
export const usdBrief = (micro: number): string => {
  const dollars = micro / 1_000_000;
  return dollars >= 100 ? usd0.format(dollars) : usd2.format(dollars);
};

export const rps = (value: number): string =>
  value >= 100 ? int.format(value) : num.format(value);
export const ms = (value: number | 'unstable' | string): string =>
  typeof value === 'number'
    ? `${value >= 100 ? int.format(value) : value.toFixed(1)} ms`
    : String(value);
export const pct = (fraction: number | string): string =>
  typeof fraction === 'number' ? `${Math.round(fraction * 100)}%` : String(fraction);
/** A duration in seconds as s, min or h; `unbounded` and other markers pass through. */
export const seconds = (value: number | string): string => {
  if (typeof value !== 'number') return value === 'unbounded' ? 'never' : String(value);
  if (value < 60) return `${value >= 10 ? int.format(value) : num.format(value)} s`;
  if (value < 3600) return `${num.format(value / 60)} min`;
  return `${num.format(value / 3600)} h`;
};
export const plural = (n: number, word: string): string =>
  `${int.format(n)} ${word}${n === 1 ? '' : 's'}`;

export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** A future moment, such as an invitation's or a session's expiry: "in 6 d", or "expired". */
export function timeUntil(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  if (seconds <= 0) return 'expired';
  if (seconds < 60) return 'in under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} h`;
  return `in ${Math.round(hours / 24)} d`;
}
