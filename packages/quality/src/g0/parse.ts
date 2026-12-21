import type { ParsedSpan, StatedInputName } from '@systemcraft/domain';

// G0 step A (DEV-3 E3-D1-04, A§10.5): code parses every quantity in the requirement before any model output is
// trusted. Each quantity becomes a ParsedSpan with its value in the field's unit, the fields its surrounding words
// allow, and its [start, end) offsets in UTF-16 code units of the NFC-normalised text (String#slice), so the UI
// highlights exactly what G0 parsed. Input IDs are in-1, in-2, … in text order.

export type QuantityUnit =
  'rps' | 'x' | 's' | 'per_month' | 'usd' | 'ms' | 'fraction' | 'KB' | 'records_per_file';

/** The unit each stated input takes; a span binds to a field only in that field's unit. */
export const FIELD_UNITS: Readonly<Record<StatedInputName, QuantityUnit>> = {
  rps: 'rps',
  peakMultiplier: 'x',
  peakDurationSec: 's',
  peaksPerMonth: 'per_month',
  budgetUsd: 'usd',
  maxLatencyMs: 'ms',
  readShare: 'fraction',
  payloadKB: 'KB',
  cacheHitRatio: 'fraction',
  recordsPerFile: 'records_per_file',
  rateLimitRps: 'rps',
  sendRatePerSec: 'rps',
};

const NUMBER = /(?<![\p{L}\p{N}_.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?!\d)/gu;
const MAGNITUDE = /^\s?([kKmM])(?![\p{L}\p{N}])/u;
const CLAUSE_BOUNDARY = /[.;!?\n](?!\d)/g;
const WINDOW = 80;

const MONEY_SUFFIX = /^\s*(?:USD|usd|dollars?)\b(?:\s*(?:\/|per|a)\s*(?:month|mo)\b)?/;
const MONEY_PERIOD = /^\s*(?:\/|per|a)\s*(?:month|mo)\b/;
const FREQUENCY =
  /^\s*(?:times|peaks?|spikes?|x|×)?\s*(?:a|per|each|every|\/)\s*month\b|^\s*times\s+(?:a|per|each|every)\s+month\b/i;
const MULTIPLIER = /^\s?(?:×|x|X)(?![\p{L}\p{N}])/u;
const RPS =
  /^\s*(?:rps|qps|tps)\b|^\s*(?:req|reqs|requests?|events?|messages?|msgs?|orders?|calls?|emails?|ops|operations?|transactions?)\s*(?:\/|per|a)\s*(?:s|sec|second)\b|^\s*\/\s*(?:s|sec|second)\b|^\s*per\s+second\b/i;
const MILLISECONDS = /^\s*(?:ms|msec|milliseconds?)\b/i;
const SECONDS = /^\s*(?:s|secs?|seconds?)\b/i;
const MINUTES = /^\s*(?:min|mins|minutes?)\b/i;
const HOURS = /^\s*(?:h|hrs?|hours?)\b/i;
const PERCENT = /^\s*(?:%|percent\b)/i;
const KILOBYTES = /^\s*(?:KB|kB|kb|KiB|kilobytes?)\b/;
const MEGABYTES = /^\s*(?:MB|MiB|megabytes?)\b/;
const RECORDS_PER_FILE = /^\s*records?\s*(?:\/|per|a|in\s+each)\s*file\b/i;

const PERCENTILE = /\bp(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s+percentile\b/gi;
const LATENCY_CONTEXT = /latenc|respon|p\d{1,2}\b|percentile/i;
const PEAK_CONTEXT = /peak|spike|surge|burst|\d\s?(?:×|x)(?![\p{L}\p{N}])/iu;
const LIMIT_CONTEXT =
  /\b(?:rate[- ]?limit\w*|limit(?:ed|s)?\s+(?:to|at|of)|quota|provider|allows?|capped\s+at|throttl\w*)\b/i;
const SEND_CONTEXT = /\b(?:send(?:s|ing)?|e-?mails?|sms|notifications?)\b/i;
const READ_CONTEXT = /\breads?\b/i;
const HIT_CONTEXT = /\bhit\b|\bcache\b/i;

/** The clause before `index` (back to the previous sentence boundary, at most WINDOW code units). */
function clauseBefore(text: string, index: number): string {
  const from = Math.max(0, index - WINDOW);
  const window = text.slice(from, index);
  let cut = 0;
  for (const match of window.matchAll(CLAUSE_BOUNDARY)) cut = match.index + 1;
  return window.slice(cut);
}

function clauseAfter(text: string, index: number): string {
  const window = text.slice(index, index + WINDOW / 2);
  const boundary = window.search(CLAUSE_BOUNDARY);
  return boundary === -1 ? window : window.slice(0, boundary);
}

/** The last percentile named in the clause ('p99 under 300 ms' → 99), with where its token starts. */
function percentileBefore(text: string, index: number): { value: number; start: number } | null {
  const clause = clauseBefore(text, index);
  const offset = index - clause.length;
  let found: { value: number; start: number } | null = null;
  for (const match of clause.matchAll(PERCENTILE)) {
    const value = Number(match[1] ?? match[2]);
    if (value >= 1 && value <= 99) found = { value, start: offset + match.index };
  }
  return found;
}

type Quantity = {
  value: number;
  unit: QuantityUnit;
  end: number;
  start?: number;
  percentile?: number | null;
  fields: StatedInputName[];
};

function rpsFields(context: string): StatedInputName[] {
  if (SEND_CONTEXT.test(context)) return ['sendRatePerSec'];
  if (LIMIT_CONTEXT.test(context)) return ['rateLimitRps'];
  return ['rps'];
}

function classify(text: string, start: number, numberEnd: number, base: number): Quantity | null {
  let value = base;
  let end = numberEnd;
  const magnitude = MAGNITUDE.exec(text.slice(end));
  if (magnitude !== null) {
    value *= magnitude[1]?.toLowerCase() === 'k' ? 1_000 : 1_000_000;
    end += magnitude[0].length;
  }
  const rest = text.slice(end);
  const before = clauseBefore(text, start);
  const after = clauseAfter(text, end);
  const at = (pattern: RegExp) => pattern.exec(rest);

  const dollar = text[start - 1] === '$';
  const moneySuffix = at(MONEY_SUFFIX);
  if (dollar || moneySuffix !== null) {
    const period = dollar ? at(MONEY_PERIOD) : null;
    const length = (moneySuffix ?? period)?.[0].length ?? 0;
    return {
      value,
      unit: 'usd',
      start: dollar ? start - 1 : start,
      end: end + length,
      fields: ['budgetUsd'],
    };
  }
  const frequency = at(FREQUENCY);
  if (frequency !== null) {
    return { value, unit: 'per_month', end: end + frequency[0].length, fields: ['peaksPerMonth'] };
  }
  const multiplier = at(MULTIPLIER);
  if (multiplier !== null) {
    return { value, unit: 'x', end: end + multiplier[0].length, fields: ['peakMultiplier'] };
  }
  const recordsPerFile = at(RECORDS_PER_FILE);
  if (recordsPerFile !== null) {
    return {
      value,
      unit: 'records_per_file',
      end: end + recordsPerFile[0].length,
      fields: ['recordsPerFile'],
    };
  }
  const rps = at(RPS);
  if (rps !== null) {
    return { value, unit: 'rps', end: end + rps[0].length, fields: rpsFields(before + rps[0]) };
  }
  const milliseconds = at(MILLISECONDS);
  const durations: [RegExp, number][] = [
    [SECONDS, 1],
    [MINUTES, 60],
    [HOURS, 3_600],
  ];
  if (milliseconds !== null) {
    const percentile = percentileBefore(text, start);
    return {
      value,
      unit: 'ms',
      start: percentile?.start ?? start,
      end: end + milliseconds[0].length,
      percentile: percentile?.value ?? null,
      fields: ['maxLatencyMs'],
    };
  }
  for (const [pattern, seconds] of durations) {
    const duration = at(pattern);
    if (duration === null) continue;
    if (LATENCY_CONTEXT.test(before)) {
      const percentile = percentileBefore(text, start);
      return {
        value: value * seconds * 1_000,
        unit: 'ms',
        start: percentile?.start ?? start,
        end: end + duration[0].length,
        percentile: percentile?.value ?? null,
        fields: ['maxLatencyMs'],
      };
    }
    return {
      value: value * seconds,
      unit: 's',
      end: end + duration[0].length,
      fields: PEAK_CONTEXT.test(before) ? ['peakDurationSec'] : [],
    };
  }
  const percent = at(PERCENT);
  if (percent !== null) {
    const context = `${before} ${after}`;
    const fields: StatedInputName[] = [];
    if (READ_CONTEXT.test(context)) fields.push('readShare');
    if (HIT_CONTEXT.test(context)) fields.push('cacheHitRatio');
    return { value: value / 100, unit: 'fraction', end: end + percent[0].length, fields };
  }
  const kilobytes = at(KILOBYTES);
  if (kilobytes !== null) {
    return { value, unit: 'KB', end: end + kilobytes[0].length, fields: ['payloadKB'] };
  }
  const megabytes = at(MEGABYTES);
  if (megabytes !== null) {
    return {
      value: value * 1_024,
      unit: 'KB',
      end: end + megabytes[0].length,
      fields: ['payloadKB'],
    };
  }
  return null;
}

/** Parses every typed quantity in the NFC-normalised text, in order, unbound. */
export function parseQuantities(text: string): ParsedSpan[] {
  const normalised = text.normalize('NFC');
  const spans: ParsedSpan[] = [];
  let consumed = 0;
  for (const match of normalised.matchAll(NUMBER)) {
    const start = match.index;
    if (start < consumed) continue;
    const [whole, integer = '0', fraction] = match;
    const base = Number(
      `${integer.replaceAll(',', '')}${fraction === undefined ? '' : `.${fraction}`}`,
    );
    const quantity = classify(normalised, start, start + whole.length, base);
    if (quantity === null) continue;
    consumed = quantity.end;
    spans.push({
      inputId: `in-${spans.length + 1}`,
      span: [quantity.start ?? start, quantity.end],
      value: quantity.value,
      unit: quantity.unit,
      percentile: quantity.percentile ?? null,
      candidateFields: quantity.fields,
      binding: null,
    });
  }
  return spans;
}
