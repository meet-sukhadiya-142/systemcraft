import {
  BUDGET_LIMIT_MICRO_USD,
  BUDGET_THRESHOLDS,
  RatesCard,
  type LedgerSettlement,
} from '@systemcraft/domain';
import type { ProxyHeaders, Usage } from './port.js';

// DEV-3 §4 budget (T-16): a paid attempt is sent only with a true upper-bound reservation. Source 1 is confirmed rates
// plus the organisers' confirmed billing bound; source 2 is organiser-enforced fail-closed hard caps. Without either the
// attempt is held (E_RATES_UNCONFIRMED). Money is integer micro-USD; rates are decimal strings and every amount is
// computed in exact decimal arithmetic and rounded up to the micro-USD once.

/** A non-negative decimal as an exact fraction `units / 10^scale`. */
type Decimal = { units: bigint; scale: number };

const DECIMAL = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** Parses '3.00', '0.000015' or a proxy float such as '1.5e-05'; null for anything else (negative included). */
export function parseDecimal(text: string): Decimal | null {
  const match = DECIMAL.exec(text.trim());
  if (match === null) return null;
  const [, whole = '0', fraction = '', exponent = '0'] = match;
  const shift = fraction.length - Number(exponent);
  const units = BigInt(`${whole}${fraction}`);
  return shift >= 0 ? { units, scale: shift } : { units: units * 10n ** BigInt(-shift), scale: 0 };
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function toSafeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Amount exceeds the safe integer range');
  }
  return Number(value);
}

/** Σ tokens × USD-per-million-tokens is micro-USD; rounded up once. */
function tokensCostMicroUsd(terms: readonly { tokens: number; rate: Decimal }[]): bigint {
  const scale = terms.reduce((max, term) => Math.max(max, term.rate.scale), 0);
  const scaled = terms.reduce(
    (sum, term) =>
      sum + BigInt(term.tokens) * term.rate.units * 10n ** BigInt(scale - term.rate.scale),
    0n,
  );
  return ceilDiv(scaled, 10n ** BigInt(scale));
}

/** USD (a decimal string) → micro-USD, rounded up. */
export function usdToMicroUsd(usd: string): number | null {
  const value = parseDecimal(usd);
  if (value === null) return null;
  return toSafeNumber(ceilDiv(value.units * 1_000_000n, 10n ** BigInt(value.scale)));
}

type ModelRate = { input: Decimal; output: Decimal };

function rateOf(card: RatesCard, model: string): ModelRate | null {
  const rate = card.models[model]?.rate;
  if (rate === undefined || rate === null) return null;
  const input = parseDecimal(rate.inputUsdPerMTok);
  const output = parseDecimal(rate.outputUsdPerMTok);
  return input === null || output === null ? null : { input, output };
}

function maxDecimal(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  const left = a.units * 10n ** BigInt(scale - a.scale);
  const right = b.units * 10n ** BigInt(scale - b.scale);
  return left >= right ? a : b;
}

/**
 * Source 1 (errata 2026-12-19): ceil(attempts × ((requestBytes + overheadTokens) × inputRate + outputCap × outputRate)),
 * with the highest input and output rates, taken separately, across every model that may serve the route.
 */
export function boundReservationMicroUsd(input: {
  attempts: number;
  requestBytes: number;
  overheadTokens: number;
  outputCap: number;
  inputRate: string;
  outputRate: string;
}): number {
  const inputRate = parseDecimal(input.inputRate);
  const outputRate = parseDecimal(input.outputRate);
  if (inputRate === null || outputRate === null) throw new RangeError('Rates are decimal strings');
  const single = [
    { tokens: input.requestBytes + input.overheadTokens, rate: inputRate },
    { tokens: input.outputCap, rate: outputRate },
  ];
  const repeated = single.map((term) => ({ ...term, tokens: term.tokens * input.attempts }));
  return toSafeNumber(tokensCostMicroUsd(repeated));
}

/** The planning estimate (A§10.2): headroom and display only, never a bound on its own. */
function estimateMicroUsd(
  card: RatesCard,
  rate: ModelRate,
  requestBytes: number,
  outputCap: number,
) {
  return toSafeNumber(
    tokensCostMicroUsd([
      { tokens: requestBytes + card.estimateOverheadTokens, rate: rate.input },
      { tokens: outputCap, rate: rate.output },
    ]),
  );
}

export type Authorisation =
  | {
      ok: true;
      source: 'billing_bound';
      reserveMicroUsd: number;
      servedBy: readonly string[];
      overheadTokens: number;
      maxAttempts: number;
    }
  | { ok: true; source: 'hard_caps_per_class'; reserveMicroUsd: number }
  /** The attempt reserves the whole cap and runs alone; the ledger refuses it when the cap exceeds the class headroom. */
  | { ok: true; source: 'hard_caps_single_key'; reserveMicroUsd: number }
  | { ok: false; code: 'E_RATES_UNCONFIRMED'; estimateMicroUsd: number | null };

/** Which upper-bound source, if any, authorises a paid attempt on `model` (DEV-3 §4). */
export function authorisePaidAttempt(input: {
  card: RatesCard;
  model: string;
  requestBytes: number;
  outputCap: number;
}): Authorisation {
  const { card, model, requestBytes, outputCap } = input;
  const rate = rateOf(card, model);
  // A model without a sourced rate is neither probed nor routed, even under hard caps (errata 2026-12-19).
  if (rate === null) return { ok: false, code: 'E_RATES_UNCONFIRMED', estimateMicroUsd: null };
  const bound = card.models[model]?.billingBound ?? null;
  if (bound !== null) {
    const rates = bound.servedBy.map((served) => rateOf(card, served));
    if (rates.every((served): served is ModelRate => served !== null)) {
      const highestInput = rates.map((served) => served.input).reduce(maxDecimal);
      const highestOutput = rates.map((served) => served.output).reduce(maxDecimal);
      return {
        ok: true,
        source: 'billing_bound',
        reserveMicroUsd: toSafeNumber(
          tokensCostMicroUsd([
            {
              tokens: (requestBytes + bound.overheadTokens) * bound.maxAttempts,
              rate: highestInput,
            },
            { tokens: outputCap * bound.maxAttempts, rate: highestOutput },
          ]),
        ),
        servedBy: bound.servedBy,
        overheadTokens: bound.overheadTokens,
        maxAttempts: bound.maxAttempts,
      };
    }
  }
  const estimate = estimateMicroUsd(card, rate, requestBytes, outputCap);
  if (card.hardCaps?.mode === 'per_class') {
    return { ok: true, source: 'hard_caps_per_class', reserveMicroUsd: estimate };
  }
  if (card.hardCaps?.mode === 'single_key') {
    // Conservative: the whole cap, not the key's remaining cap, because BudgetLedgerPort has no headroom or per-key
    // spend read; the ledger's class-line check refuses a cap that does not fit. Revisit with E4-D3-03 (the ledger).
    const cap = usdToMicroUsd(card.hardCaps.capUsd);
    if (cap !== null) return { ok: true, source: 'hard_caps_single_key', reserveMicroUsd: cap };
  }
  return { ok: false, code: 'E_RATES_UNCONFIRMED', estimateMicroUsd: estimate };
}

/** Loads config/rates.json; a card that fails the contract (e.g. hardCaps without failClosed: true) does not load. */
export function loadRatesCard(raw: unknown): RatesCard {
  return RatesCard.parse(raw);
}

/**
 * What the attempt's ledger row is settled with (DEV-3 §4 "Reservation and settlement"). The cost is the proxy's
 * x-litellm-response-cost when present, else reported usage × the confirmed rates; it describes only the attempt that
 * answered, so the ledger settles it only when both attempt counts are 0 and otherwise keeps the row `unknown` at its
 * reservation (an `exceeded` bound check aside). An omitted attempt header is null unless the card records the
 * organisers' proxyHeaders confirmation.
 */
export function settlementFor(input: {
  card: RatesCard;
  model: string;
  proxy: ProxyHeaders;
  usage: Usage | null;
  spanId: string | null;
  maxAttempts: number | null;
}): { costMicroUsd: number | null; meta: LedgerSettlement } {
  const { card, proxy, usage } = input;
  const omittedMeansZero = card.proxyHeaders !== null;
  const attemptedRetries = proxy.attemptedRetries ?? (omittedMeansZero ? 0 : null);
  const attemptedFallbacks = proxy.attemptedFallbacks ?? (omittedMeansZero ? 0 : null);
  const proxyCost = proxy.responseCostUsd === null ? null : usdToMicroUsd(proxy.responseCostUsd);
  const rate = rateOf(card, input.model);
  let costMicroUsd: number | null = null;
  let costSource: LedgerSettlement['costSource'] = null;
  if (proxyCost !== null) {
    costMicroUsd = proxyCost;
    costSource = 'proxy';
  } else if (usage !== null && rate !== null) {
    costMicroUsd = toSafeNumber(
      tokensCostMicroUsd([
        { tokens: usage.inputTokens, rate: rate.input },
        { tokens: usage.outputTokens, rate: rate.output },
      ]),
    );
    costSource = 'usage_rates';
  }
  return {
    costMicroUsd,
    meta: {
      spanId: input.spanId,
      costSource,
      gatewayKeySpendMicroUsd: proxy.keySpendUsd === null ? null : usdToMicroUsd(proxy.keySpendUsd),
      proxyCallId: proxy.callId,
      attemptedRetries,
      attemptedFallbacks,
      maxAttempts: input.maxAttempts,
    },
  };
}

export type LedgerRowStatus = 'reserved' | 'settled' | 'unknown' | 'exceeded' | 'released';

/**
 * The ledger's settle decision (DEV-4 §3.7, mirrored by the in-memory ledger): a known cost settles only when both
 * attempt counts are 0; a cost above the reservation, or more proxy attempts than the bound's maxAttempts, is
 * `exceeded`; anything else stays `unknown` at its reservation.
 */
export function settledStatus(
  reservedMicroUsd: number,
  costMicroUsd: number | null,
  meta: Pick<LedgerSettlement, 'attemptedRetries' | 'attemptedFallbacks' | 'maxAttempts'>,
): 'settled' | 'unknown' | 'exceeded' {
  const proxyAttempts = 1 + (meta.attemptedRetries ?? 0) + (meta.attemptedFallbacks ?? 0);
  if (costMicroUsd !== null && costMicroUsd > reservedMicroUsd) return 'exceeded';
  if (meta.maxAttempts !== null && proxyAttempts > meta.maxAttempts) return 'exceeded';
  if (costMicroUsd !== null && meta.attemptedRetries === 0 && meta.attemptedFallbacks === 0) {
    return 'settled';
  }
  return 'unknown';
}

/**
 * Serialised mode without a call ID (errata 2026-12-19): the key's spend change settles a row only when both reads
 * exist from the same source, the change is positive and within the reservation, and every earlier row on the key was
 * already resolved when this call started. A delayed charge lands in a later window, so a later row never settles from
 * its own change while an earlier one was unresolved, even after that one is resolved.
 */
export function spendChangeSettlement(input: {
  reservedMicroUsd: number;
  spendBefore: { microUsd: number; source: string } | null;
  spendAfter: { microUsd: number; source: string } | null;
  earlierRowsResolvedBeforeStart: boolean;
}): { status: 'settled'; costMicroUsd: number } | { status: 'unknown' } {
  const { spendBefore, spendAfter } = input;
  if (spendBefore === null || spendAfter === null || spendBefore.source !== spendAfter.source) {
    return { status: 'unknown' };
  }
  const change = spendAfter.microUsd - spendBefore.microUsd;
  if (change <= 0 || change > input.reservedMicroUsd || !input.earlierRowsResolvedBeforeStart) {
    return { status: 'unknown' };
  }
  return { status: 'settled', costMicroUsd: change };
}

export type BudgetState = 'ok' | 'warn' | 'demo_only' | 'blocked';

const WARN_PERCENT = BigInt(Math.round(BUDGET_THRESHOLDS.warn * 100));
const NON_DEMO_PERCENT = BigInt(Math.round(BUDGET_THRESHOLDS.nonDemoBlock * 100));

/** BudgetSummary.state from committed spend: warn from 60%, demo-only from 85%, blocked at the $10 limit. */
export function budgetState(
  committedMicroUsd: number,
  limitMicroUsd = BUDGET_LIMIT_MICRO_USD,
): BudgetState {
  const committed = BigInt(committedMicroUsd) * 100n;
  const limit = BigInt(limitMicroUsd);
  if (committed >= limit * 100n) return 'blocked';
  if (committed >= limit * NON_DEMO_PERCENT) return 'demo_only';
  return committed >= limit * WARN_PERCENT ? 'warn' : 'ok';
}

/**
 * Whether a reservation fits: never past the $10 limit, and a call not tagged `demo` never into the last 15% kept for
 * the demo (the non-demo 85% line).
 */
export function reservationFits(
  committedMicroUsd: number,
  amountMicroUsd: number,
  tag: string | null,
  limitMicroUsd = BUDGET_LIMIT_MICRO_USD,
): boolean {
  const after = BigInt(committedMicroUsd + amountMicroUsd) * 100n;
  const limit = BigInt(limitMicroUsd);
  if (after > limit * 100n) return false;
  return tag === 'demo' || after <= limit * NON_DEMO_PERCENT;
}
