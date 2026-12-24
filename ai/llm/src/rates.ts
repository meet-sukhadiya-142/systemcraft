import { type RatesCard, ratesCardSchema } from '@systemcraft/domain';
import card from '../config/rates.json' with { type: 'json' };

// The rates and bound card (CONTRACTS RatesCard, module 09 client specification). Rates are USD per million tokens
// in the card and integer micro-USD per million tokens here, so every cost is exact integer arithmetic. A card that
// breaks the contract (a hard cap without `failClosed: true`, a rate with more than six decimals) stops the process.

export type { RatesCard };

export const RATES_CARD: RatesCard = ratesCardSchema.parse(card);

/** Integer micro-USD per million tokens. */
export interface Rate {
  input: number;
  output: number;
  source: string;
}

const MILLION = 1_000_000;
const toMicro = (usdPerMTok: number): number => Math.round(usdPerMTok * MILLION);

/** The model's sourced rate, or null when the card has none (the model is then neither routed nor probed). */
export function rateOf(model: string, rates: RatesCard = RATES_CARD): Rate | null {
  const entry = Object.hasOwn(rates.models, model) ? rates.models[model] : undefined;
  if (!entry?.rate) return null;
  return {
    input: toMicro(entry.rate.inputUsdPerMTok),
    output: toMicro(entry.rate.outputUsdPerMTok),
    source: entry.rate.source,
  };
}

/** Cost in micro-USD of the given tokens, rounded up to the micro-USD. */
export const costMicroUsd = (rate: Rate, inputTokens: number, outputTokens: number): number =>
  Math.ceil((inputTokens * rate.input + outputTokens * rate.output) / MILLION);

/** A USD amount (for example the proxy's cost header), rounded up to the micro-USD. */
export const usdToMicro = (usd: number): number =>
  Math.ceil(Math.round(usd * MILLION * 1000) / 1000);

/**
 * What makes a reservation a trusted upper bound (module 09 bound-source gate, errata 2026-12-19): the organisers'
 * billing bound for the model (source 1), their fail-closed hard caps (source 2), or the app-side cap. The app cap is
 * accepted where the card records the team's decision on proposal P-1, and on `local`, where only a developer's own
 * key may be configured.
 */
export type BoundSource = 'billing_bound' | 'hard_caps' | 'app_cap';
export type SpendEnv = 'local' | 'preview' | 'crest' | 'spike';

export function boundSourceOf(
  model: string,
  appEnv: SpendEnv,
  rates: RatesCard = RATES_CARD,
): BoundSource | null {
  const entry = Object.hasOwn(rates.models, model) ? rates.models[model] : undefined;
  if (entry?.billingBound) return 'billing_bound';
  if (rates.hardCaps) return 'hard_caps';
  if (rates.appCap || appEnv === 'local') return 'app_cap';
  return null;
}

export type Reservation =
  | {
      ok: true;
      microUsd: number;
      bound: BoundSource;
      /** Billed input tokens per attempt are at most request bytes + this. */
      overheadTokens: number;
      attempts: number;
    }
  | { ok: false; code: 'E_RATES_UNCONFIRMED' };

/**
 * `reserve = ceil_to_µUSD(attempts × ((requestBytes + overheadTokens) × inputRate + outputCap × outputRate))`. Under a
 * billing bound the confirmed `maxAttempts` and `overheadTokens` apply and the highest rates among the models the
 * proxy may serve; otherwise one attempt and the card's `estimateOverheadTokens`. Without a sourced rate or an
 * accepted bound source nothing may be sent.
 */
export function reservationFor(
  model: string,
  requestBytes: number,
  outputCap: number,
  appEnv: SpendEnv,
  rates: RatesCard = RATES_CARD,
): Reservation {
  const rate = rateOf(model, rates);
  const bound = boundSourceOf(model, appEnv, rates);
  if (!rate || !bound) return { ok: false, code: 'E_RATES_UNCONFIRMED' };
  let { input, output } = rate;
  let attempts = 1;
  let overheadTokens = rates.estimateOverheadTokens;
  const billing = rates.models[model]?.billingBound;
  if (bound === 'billing_bound' && billing) {
    attempts = billing.maxAttempts;
    overheadTokens = billing.overheadTokens;
    for (const served of billing.servedBy) {
      const other = rateOf(served, rates);
      if (!other) return { ok: false, code: 'E_RATES_UNCONFIRMED' };
      input = Math.max(input, other.input);
      output = Math.max(output, other.output);
    }
  }
  const perAttempt = (requestBytes + overheadTokens) * input + outputCap * output;
  return {
    ok: true,
    microUsd: Math.ceil((attempts * perAttempt) / MILLION),
    bound,
    overheadTokens,
    attempts,
  };
}

/** `BudgetSummary.ratesConfirmed`: every routed model has a sourced rate and an accepted bound source. */
export const ratesConfirmed = (
  models: readonly string[],
  appEnv: SpendEnv,
  rates: RatesCard = RATES_CARD,
): boolean =>
  models.length > 0 &&
  models.every((m) => rateOf(m, rates) !== null && boundSourceOf(m, appEnv, rates) !== null);
