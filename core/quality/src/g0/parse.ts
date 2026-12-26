import type { ParsedSpan } from '@systemcraft/domain';

// AIA-01, module 11 §2.5: every typed quantity of a requirement with its place in the text and the engine inputs its
// surrounding words allow. Offsets are UTF-16 code units of the NFC-normalised text, end-exclusive.

export type Quantity = Omit<ParsedSpan, 'binding'>;

/** Not an engine input: traffic given for the peak itself (`peaks at 20,000 RPS`), which reconciliation derives. */
export const PEAK_RPS = 'peakRps';

type Raw = Omit<Quantity, 'inputId'>;

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const SCALED = String.raw`${NUM}\s?(k|m|bn?|thousand|million|billion)?`;
const START = String.raw`(?<![\w.,$])`;
const END = String.raw`(?!\w)`;

const PEAK = /\b(?:peak|spik|surg|burst|sale|rush|black friday)/i;
/** Everyday words for a peak: `traffic triples`, `jumps to 4x`, `three times the usual load`. */
const RISES =
  /\b(?:doubl|tripl|quadrupl|jump|soar|climb)\w*|\b(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)\s?(?:x|×|times)\s(?:the\s|as\s)?(?:usual|normal|average|traffic|load|much|many)/i;
const TRAFFIC =
  /\b(?:traffic|load|requests?|visits?|visitors?|users?|orders?|demand|volume|usage|rps|qps|busy|normal|usual)\b/i;
const PRICE = /\b(?:cost|price|budget|spend|bill|storage|data|latency|retry|retries)\b/i;
const isRise = (words: string): boolean =>
  RISES.test(words) && TRAFFIC.test(words) && !PRICE.test(words);
const PROVIDER = /\b(?:provider|third.party|partner|vendor|external)/i;
/** Words for data that goes to somebody: its size may be that of a call to an outside service. */
const SENT =
  /\b(?:sends?|sent|sending|posts?|posted|pushe[sd]|forward(?:s|ed)?|passe[sd]|deliver(?:s|ed)?)\b.*\bto\b/i;
/** Things with a size of their own, whatever the size of a request is. */
const FILES =
  /\b(?:images?|photos?|pictures?|thumbnails?|videos?|clips?|songs?|files?|documents?|pdfs?|media|uploads?|attachments?|assets?)\b/i;
/** What a system does to a piece of work that nobody waits for. A checkout is not a check. */
const FINISHES =
  /\b(?:check(?:s|ed|ing)?(?!\s?-?out)\b|(?:grad|process|stor|sav|index|updat|visibl|availabl|notif|alert|generat|analy[sz]|sync|appear|email|e-mail|scor|detect|answer|handl|flag|validat|verif|record|complet|finish|calculat|count|react|respon[ds]|repl(?:y|ies)|sent|sends?)\w*)/i;
/** A promise of people is no deadline of the design. */
const PEOPLE =
  /\b(?:team|staff|support|agents?|humans?|person|people|employees?|drivers?|couriers?|doctors?|teachers?|by hand|manually)\b/i;
const LIMIT = /\b(?:limit(?:s|ed)?|quota|at most|no more than|allows?|accepts?|caps?|capped)\b/i;

const SCALE: Readonly<Record<string, number>> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};
/** Removes the binary noise a unit conversion adds, so `1.005k` is 1,005. */
const tidy = (value: number): number => Math.round(value * 1e6) / 1e6;
const number = (digits: string | undefined, scale?: string): number =>
  tidy(Number((digits ?? '').replaceAll(',', '')) * (SCALE[(scale ?? '').toLowerCase()] ?? 1));

const SECONDS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86_400 };
/** Small numbers as people write them. `an` and `a` only count in front of a unit. */
const COUNT: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
  sixty: 60,
  half: 0.5,
};
const COUNTS = Object.keys(COUNT).join('|');
const TIMES: Readonly<Record<string, number>> = {
  doubl: 2,
  tripl: 3,
  quadr: 4,
  twice: 2,
  twof: 2,
  three: 3,
  four: 4,
};
/** Occurrences a month; a month is 30 days and 4 weeks, so counts stay whole (V8). */
const PER_MONTH: Readonly<Record<string, number>> = { d: 30, n: 30, w: 4, m: 1 };

/** The words around a match: its own clause, the clauses before it in the same sentence, and the text either side. */
interface Around {
  clause: string;
  previous: string;
  before: string;
  after: string;
  /** Offset of the match inside `clause`. */
  at: number;
}

const CLAUSE = /[,;:]\s|\s(?:and|with|but|while|plus)\s|[.!?](?=\s|$)|\n/gi;
const SENTENCE_END = /^[.!?\n]/;

function around(text: string, start: number, end: number): Around {
  let from = 0;
  let to = text.length;
  let clauses: number[] = [];
  for (const match of text.matchAll(CLAUSE)) {
    if (match.index >= end) {
      to = match.index;
      break;
    }
    if (match.index + match[0].length <= start) {
      clauses = SENTENCE_END.test(match[0]) ? [] : [...clauses, from];
      from = match.index + match[0].length;
    }
  }
  return {
    clause: text.slice(from, to),
    previous: text.slice(clauses.at(-2) ?? clauses.at(-1) ?? from, from),
    before: text.slice(from, start),
    after: text.slice(end, to),
    at: start - from,
  };
}

const PERCENTILE = /\bp(\d{2}(?:\.\d+)?)\b|\b(\d{2}(?:\.\d+)?)(?:th|st|nd|rd)\s+percentile/i;
const percentileOf = (clause: string): Pick<Raw, 'percentile'> => {
  const match = PERCENTILE.exec(clause);
  return match ? { percentile: Number(match[1] ?? match[2]) } : {};
};

/** Whether a duration or a frequency describes the peak rather than a hold, a deadline or a schedule. */
const ofPeak = ({ clause, previous }: Around): boolean =>
  (PEAK.test(previous + clause) || isRise(previous + clause)) &&
  !/\b(?:hold|held|reserv|expir|time.?out|session|retention|retain|process|deliver|within|report)/i.test(
    clause,
  );

function rateFields({ clause, before, after }: Around): string[] {
  const peakBefore =
    /\b(?:peak|spik|surg|burst)\w*(?:\s+(?:traffic|load|rate|throughput))?(?:\s+(?:of|at|to|is|are|reach(?:es|ing)?|up|around|about))*\s*$/i;
  if (
    peakBefore.test(before) ||
    /^\s*(?:(?:at|during|in|on)\s+)?(?:the\s+)?(?:peak|spike|surge|burst)/i.test(after)
  ) {
    return [PEAK_RPS];
  }
  const [provider, limit] = [PROVIDER.test(clause), LIMIT.test(clause)];
  if (provider && limit) return ['rateLimitRps'];
  return provider || limit ? ['rps', 'rateLimitRps'] : ['rps'];
}

/** A percentage describes the nearest of reads, writes and cache hits in its clause. */
function shareOf(percent: number, { clause, at }: Around, length: number): Raw['candidateFields'] {
  if (percent > 100) return [];
  let best: { field: string; distance: number } | null = null;
  for (const [field, words] of [
    ['readShare', /\breads?\b/gi],
    ['writeShare', /\bwrites?\b/gi],
    ['cacheHitRatio', /\b(?:cach\w*|hits?)\b/gi],
  ] as const) {
    for (const match of clause.matchAll(words)) {
      const distance =
        match.index >= at ? match.index - at - length : at - match.index - match[0].length;
      if (!best || distance < best.distance) best = { field, distance };
    }
  }
  return best ? [best.field] : [];
}

type Rule = {
  pattern: RegExp;
  read: (
    match: RegExpExecArray | RegExpMatchArray,
    near: Around,
  ) => Pick<Raw, 'value' | 'unit' | 'candidateFields'>;
  /** Counts as the traffic only when nothing in the text gives it plainly: `40 orders a second` beside `2,000 RPS`. */
  soft?: true;
};
/** What a duration in seconds, of either spelling, describes. */
function durationFields(value: number, unit: string, near: Around): ReturnType<Rule['read']> {
  const latency =
    unit === 's' &&
    !PROVIDER.test(near.clause) &&
    /\b(?:latency|respon[ds]\w*|loads?|p\d{2})\b/i.test(near.clause);
  const peak = ofPeak(near);
  if (latency && !peak)
    return { value: tidy(value * 1000), unit: 'ms', candidateFields: ['maxLatencyMs'] };
  // `graded within 5 minutes`: how late work may finish that nobody waits for.
  const deadline =
    !peak &&
    unit !== 's' &&
    value <= 86_400 &&
    /\b(?:within|no later than|in under|less than|at most|up to)\s+(?:about\s+|around\s+)?$/i.test(
      near.before,
    ) &&
    FINISHES.test(near.clause) &&
    !PEOPLE.test(near.clause);
  return {
    value,
    unit: 's',
    candidateFields: [
      ...(peak ? ['peakDurationSec'] : []),
      ...(latency ? ['maxLatencyMs'] : []),
      ...(deadline ? ['asyncTargetSec'] : []),
    ],
  };
}
const pattern = (source: string): RegExp => new RegExp(source, 'gi');
const PERIOD = String.raw`(month|mo|year|yr|annum|week|day|hour|request|order|user|ticket|transaction|customer)`;

/** Earlier rules win where two match the same text. */
const RULES: readonly Rule[] = [
  {
    // 80/20 read/write
    pattern: pattern(
      String.raw`${START}(\d{1,3})\s?[/:]\s?(\d{1,3})(?=\s+(?:reads?|writes?)\b)${END}`,
    ),
    read: ([, first, second], { after }) => {
      const reads = /^\s+read/i.test(after) ? Number(first) : Number(second);
      const valid = Number(first) + Number(second) === 100;
      return {
        value: tidy(reads / 100),
        unit: 'ratio',
        candidateFields: valid ? ['readShare'] : [],
      };
    },
  },
  {
    pattern: pattern(
      String.raw`(?:US)?(?:\$\s?${SCALED}${END}|${START}${SCALED}\s?(?:USD|dollars?|bucks)\b)(?:\s?(?:/|per\b|an?\b|each\b|every\b)\s?${PERIOD}\b|\s(monthly|yearly|annually)\b)?`,
    ),
    read: (m, { clause }) => {
      const period = (m[5] ?? m[6] ?? '').toLowerCase();
      const yearly = /^(?:y|an)/.test(period);
      const amount = number(m[1] ?? m[3], m[2] ?? m[4]);
      const budget = /\b(?:budget|spend|cost|afford|pay up to)/i.test(clause);
      const isBudget = period === '' ? budget : yearly || /^mo/.test(period);
      return {
        value: yearly ? tidy(amount / 12) : amount,
        unit: 'usd',
        candidateFields: isBudget ? ['budgetUsd'] : [],
      };
    },
  },
  {
    pattern: pattern(
      String.raw`${START}${SCALED}\s?(?:emails?|e-mails?|messages?|notifications?)\s?(?:/|per\s|an?\s)\s?s(?:ec(?:ond)?)?${END}`,
    ),
    read: (m) => ({
      value: number(m[1], m[2]),
      unit: 'perSec',
      candidateFields: ['sendRatePerSec'],
    }),
  },
  {
    pattern: pattern(
      String.raw`${START}${SCALED}\s?(?:(?:rps|qps|tps)|(?:req(?:uest)?s?|quer(?:y|ies)|calls?|hits?|transactions?)\s?(?:/|per\s|an?\s)\s?(s(?:ec(?:ond)?)?|min(?:ute)?|h(?:ou)?r?|day))${END}`,
    ),
    read: (m, near) => {
      const per = SECONDS[(m[3] ?? 's').charAt(0).toLowerCase()] ?? 1;
      return {
        value: tidy(number(m[1], m[2]) / per),
        unit: 'rps',
        candidateFields: rateFields(near),
      };
    },
  },
  {
    pattern: pattern(
      String.raw`${START}${SCALED}\s?(?:records?|rows)\s?(?:/|per\s|an?\s)\s?file\b`,
    ),
    read: (m) => ({
      value: number(m[1], m[2]),
      unit: 'records',
      candidateFields: ['recordsPerFile'],
    }),
  },
  {
    pattern: pattern(String.raw`${START}${NUM}\s?(?:ms|msec|milliseconds?)${END}`),
    read: (m, { clause, before }) => ({
      value: number(m[1]),
      unit: 'ms',
      // `every 150 ms` is an interval; `every page responds within 150 ms` is a target.
      candidateFields:
        PROVIDER.test(clause) ||
        /\bevery\s+$/i.test(before) ||
        /\b(?:time.?out|retry|retries|interval)\b/i.test(clause)
          ? []
          : ['maxLatencyMs'],
    }),
  },
  {
    pattern: pattern(
      String.raw`${START}${NUM}\s?(kb|kib|mb|mib|kilobytes?|megabytes?|bytes?)${END}`,
    ),
    read: (m, { clause }) => {
      const unit = (m[2] ?? '').charAt(0).toLowerCase();
      const size = number(m[1]);
      return {
        value: tidy(unit === 'm' ? size * 1024 : unit === 'b' ? size / 1024 : size),
        unit: 'KB',
        candidateFields: /\b(?:memory|disk|ram)\b/i.test(clause)
          ? []
          : FILES.test(clause)
            ? ['filePayloadKB']
            : SENT.test(clause) || PROVIDER.test(clause)
              ? ['payloadKB', 'callPayloadKB']
              : ['payloadKB'],
      };
    },
  },
  {
    pattern: pattern(String.raw`${START}${NUM}\s?(?:%|percent\b)`),
    read: (m, near) => {
      const percent = number(m[1]);
      const [field] = shareOf(percent, near, m[0].length);
      return {
        value: tidy((field === 'writeShare' ? 100 - percent : percent) / 100),
        unit: 'ratio',
        candidateFields: field === undefined ? [] : [field === 'writeShare' ? 'readShare' : field],
      };
    },
  },
  {
    // 8 times a month, 8 flash sales per month, twice a week
    pattern: pattern(
      String.raw`${START}(?:${NUM}(?:\s?(?:x|×|times)|\s(?:flash[\s-])?(?:peaks?|sales?|events?|drops?|spikes?|surges?|bursts?))?|(once|twice))\s?(?:/|per\s|an?\s|every\s)\s?(month|week|day|night)\b`,
    ),
    read: (m, near) => {
      const count = m[2] ? (m[2].toLowerCase() === 'once' ? 1 : 2) : number(m[1]);
      const budget = m[2] === undefined && /\b(?:budget|spend)/i.test(near.before);
      if (budget && /^m/i.test(m[3] ?? '')) {
        return { value: count, unit: 'usd', candidateFields: ['budgetUsd'] };
      }
      return {
        value: tidy(count * (PER_MONTH[(m[3] ?? 'm').charAt(0).toLowerCase()] ?? 1)),
        unit: 'perMonth',
        candidateFields: ofPeak(near) ? ['peaksPerMonth'] : [],
      };
    },
  },
  {
    pattern: pattern(String.raw`${START}${NUM}\s?(?:x|×|times)${END}`),
    read: (m, { clause, previous }) => ({
      value: number(m[1]),
      unit: 'x',
      candidateFields:
        (PEAK.test(clause + previous) ||
          /\b(?:traffic|load|usual|normal|baseline)\b/i.test(clause)) &&
        !/\b(?:reads?|writes?|cheaper|faster|slower|cost|retry|retries)\b/i.test(clause)
          ? ['peakMultiplier']
          : [],
    }),
  },
  {
    pattern: pattern(
      String.raw`${START}${NUM}[\s-]?(s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?|days?)${END}`,
    ),
    read: (m, near) => {
      const unit = (m[2] ?? 's').charAt(0).toLowerCase();
      return durationFields(tidy(number(m[1]) * (SECONDS[unit] ?? 1)), unit, near);
    },
  },
  {
    // half an hour, two hours, a minute: only after a word that makes it a length of time, never `500 orders an hour`.
    pattern: pattern(
      String.raw`(?<=\b(?:for|lasts?|lasting|within|about|around|under|than|most|to|takes?)\s)(${COUNTS})\s(?:(?:an?|of an?)\s)?(seconds?|minutes?|hours?|days?)${END}`,
    ),
    read: (m, near) => {
      const unit = (m[2] ?? 's').charAt(0).toLowerCase();
      const count = COUNT[(m[1] ?? '').toLowerCase()] ?? 1;
      return durationFields(tidy(count * (SECONDS[unit] ?? 1)), unit, near);
    },
  },
  {
    // traffic triples, doubles in the evening, three times the usual load
    pattern: pattern(
      String.raw`\b(?:(doubl|tripl|quadrupl)(?:es?|ed|ing)|(twice|three times|four times)(?=\s(?:the\s|as\s)?(?:usual|normal|average|much|many|traffic|load)))\b`,
    ),
    read: (m, { clause }) => ({
      value: TIMES[(m[1] ?? m[2] ?? '').slice(0, 5).toLowerCase()] ?? 2,
      unit: 'x',
      candidateFields: TRAFFIC.test(clause) && !PRICE.test(clause) ? ['peakMultiplier'] : [],
    }),
  },
  {
    // 2,000 requests reach us every second, 500 page views a second
    soft: true,
    pattern: pattern(
      String.raw`${START}${SCALED}\s?(?:requests?|calls?|events?|clicks?|(?:page\s?)?views?|visits?|bids?|orders?|transactions?)(?:\s(?!(?:for|per|each|every|from)\b)[a-z]+){0,3}\s(?:per|an?|each|every)\s(second|minute|hour|day)\b`,
    ),
    read: (m, near) => ({
      value: tidy(number(m[1], m[2]) / (SECONDS[(m[3] ?? 's').charAt(0).toLowerCase()] ?? 1)),
      unit: 'rps',
      candidateFields: rateFields(near),
    }),
  },
];

/** `2-3k RPS` and `from 2,000 to 5,000 RPS`: the first number carries the unit of the second. */
const RANGE_START = new RegExp(`${START}\\$?${SCALED}\\s?(?:-|–|—|to)\\s?\\$?$`, 'i');

/** `text` must already be NFC-normalised (`requirementTextSchema`). Input IDs follow the order in the text. */
export function parseQuantities(text: string): Quantity[] {
  const found: (Raw & { soft?: true })[] = [];
  const free = (start: number, end: number) =>
    found.every(({ span: [from, to] }) => end <= from || start >= to);

  for (const { pattern: source, read, soft } of RULES) {
    for (const match of text.matchAll(source)) {
      const [start, end] = [match.index, match.index + match[0].length];
      if (!free(start, end)) continue;
      const near = around(text, start, end);
      const quantity = read(match, near);
      const percentile = quantity.unit === 'ms' ? percentileOf(near.clause) : {};
      found.push({ span: [start, end], ...quantity, ...percentile, ...(soft ? { soft } : {}) });

      const lower = RANGE_START.exec(text.slice(0, start));
      const [digits, scale] = [lower?.[1], lower?.[2]];
      if (!lower || digits === undefined || !free(lower.index, start)) continue;
      // Read the same phrase again with the first number in place of the second.
      const phrase = match[0].replace(
        new RegExp(scale ? SCALED : NUM, 'i'),
        `${digits}${scale ?? ''}`,
      );
      const [again] = phrase.matchAll(source);
      if (!again) continue;
      const length = lower[0].replace(/\s?(?:-|–|—|to)\s?\$?$/i, '').length;
      found.push({
        span: [lower.index, lower.index + length],
        ...read(again, near),
        ...percentile,
      });
    }
  }
  const plain = found.some((q) => !q.soft && q.candidateFields.includes('rps'));
  return found
    .sort((a, b) => a.span[0] - b.span[0])
    .map(({ soft, ...quantity }, index) => ({
      inputId: `in-${index + 1}`,
      ...quantity,
      ...(soft && plain ? { candidateFields: [] } : {}),
    }));
}
