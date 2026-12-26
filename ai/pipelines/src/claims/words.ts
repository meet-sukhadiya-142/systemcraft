import type { IssuedClaim } from '@systemcraft/domain';

// The only place AI output gets its figures and its direction words (T-08, T-09): both come from stored values.

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** One stored value as it is shown. Words the engine uses for no number (`unstable`) pass through. */
export function display(value: number | string, unit: string): string {
  if (typeof value === 'string') return value;
  switch (unit) {
    case 'microUSD':
      return usd.format(value / 1_000_000);
    case 'rps':
      return `${(value >= 100 ? whole : short).format(value)} RPS`;
    case 'ms':
      return `${short.format(value)} ms`;
    case 'ratio':
      return `${short.format(value * 100)}%`;
    default:
      return `${short.format(value)} ${unit}`.trimEnd();
  }
}

const NAMES: Readonly<Record<string, string>> = {
  monthlyCost: 'monthly cost',
  budget: 'monthly cost',
  systemMaxRps: 'highest sustainable traffic',
  nodeMaxRps: 'highest traffic the component allows',
  e2eMs: 'slowest-path latency',
  latency: 'slowest-path latency',
  throughput: 'highest utilisation',
  utilisation: 'utilisation',
  rho: 'utilisation',
};
export const metricName = (metric: string): string => NAMES[metric] ?? metric;

/** `B saves $47.45 a month`: the words around a delta's size, chosen by its sign. */
export function deltaWords(
  metric: string,
  comparator: IssuedClaim['comparator'],
): { before: string; after: string } {
  if (metric === 'monthlyCost') {
    if (comparator === 'lower') return { before: 'saves ', after: ' a month' };
    if (comparator === 'higher') return { before: 'costs ', after: ' more a month' };
  }
  return {
    before: `has a ${metricName(metric)} `,
    after: comparator === 'lower' ? ' lower' : ' higher',
  };
}

export const checkWords = (comparator: IssuedClaim['comparator']): string =>
  comparator === 'violates' ? 'violates' : 'meets';
