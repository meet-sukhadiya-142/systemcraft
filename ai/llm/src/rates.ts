import card from '../config/rates.json' with { type: 'json' };

// Rates card lookup. Integer micro-USD per million tokens, so every cost is exact integer arithmetic.

export interface Rate {
  input: number;
  output: number;
  source: string;
}
export type RatesCard = Readonly<Record<string, Rate>>;

export const RATES: RatesCard = card.models;

const MILLION = 1_000_000;

/** Cost in micro-USD of the given tokens, rounded up to the micro-USD. */
export const costMicroUsd = (rate: Rate, inputTokens: number, outputTokens: number): number =>
  Math.ceil((inputTokens * rate.input + outputTokens * rate.output) / MILLION);

/** A USD amount (for example the proxy's cost header), rounded up to the micro-USD. */
export const usdToMicro = (usd: number): number =>
  Math.ceil(Math.round(usd * MILLION * 1000) / 1000);
