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
  /\b(?:doubl|tripl|quadrupl|jump|soar|climb)\w*|\b(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)\s?(?:x|×|times)\s(?:the\s|as\s)?(?:usual|normal|average|traffic|load|much|many|high|busy|higher|more|that|this|it)\b|\b(?:twice|thrice)\s(?:the\s|as\s)?(?:usual|normal|average|traffic|load|much|many|high|that|this|it)\b/i;
/** `3,000 scans per second` is traffic, whatever arrives. */
const RATE = /\b(?:per|an?|each|every)\s(?:second|minute|hour)\b|\b(?:rps|qps)\b/i;
/** `3 times as much for 2 hours`: only traffic is measured by how long it lasts. */
const LASTS =
  /\bfor\s(?:[\w.-]+\s){1,3}?(?:hours?|minutes?)\b|\b(?:between|from)\s\d{1,2}(?::00)?\s?(?:am|pm)?\s(?:and|to|until|till)\s\d/i;
/** What follows a multiple of something said before it: `4 times that`, `double the usual`, `twice as many`. */
const OF_THAT =
  /^\s(?:that|this|it|as\s(?:many|much|high|busy)|(?:the\s|our\s)?(?:usual|normal|average|regular))\b/i;
/** A number of times that something is done over, or that makes something better. */
const REPEATS =
  /\b(?:again|attempts?|retry|retries|tries|try|cheaper|faster|slower|cost\w*|price\w*|copies|cop(?:y|ied)|stored)\b/i;
const TRAFFIC =
  /\b(?:traffic|load|requests?|visits?|visitors?|users?|orders?|demand|volume|usage|rps|qps|busy|normal|usual)\b/i;
const PRICE = /\b(?:cost|price|budget|spend|bill|storage|data|latency|retry|retries)\b/i;
const isRise = (words: string): boolean =>
  RISES.test(words) &&
  (TRAFFIC.test(words) || RATE.test(words) || LASTS.test(words)) &&
  !PRICE.test(words);
const PROVIDER = /\b(?:provider|third.party|partner|vendor|external)/i;
/** Everyday names of what somebody else runs, where the words `provider` or `external` are missing. */
const OUTSIDE =
  /\b(?:outside|third.party|partner|bureaus?|banks?|suppliers?|carriers?|couriers?|insurers?|acquirers?|(?:payment|sms|mail)\sgateways?|(?:fraud|identity|credit|address)\s(?:\w+\s)?checks?)\b/i;
const TAKES = /\b(?:tak(?:es?|ing)|needs?|responds?|answers?|repl(?:y|ies)|returns?)\b/i;
/** Whose time it is when the clause names the system or the people in front of it. */
const OURS =
  /\b(?:we|our|pages?|app|site|screen|customers?|users?|visitors?|decisions?|must|should|within|under|below|at most)\b/i;
/** The clause is about the system itself or its users. */
const US = /\b(?:we|our|us|pages?|app|site|customers?|users?|visitors?)\b/i;
/** `every part must stay below 70% load`: a limit for all parts, not a share of the traffic. */
const EVERY_PART =
  /\b(?:every|each|all|any|no|none of the)\s(?:\w+\s){0,2}?(?:parts?|components?|servers?|services?|machines?|nodes?|databases?)\b/i;
const BUSY = /\b(?:load(?:ed)?|busy|utili[sz]\w*|cpu|full|(?:of (?:its|their) )?capacity)\b/i;
const AT_MOST =
  /\b(?:below|under|beneath|at most|less than|no more than|more than|above|over|exceeds?|up to|max\w*)\s+(?:about\s+)?$/i;
/** The bands the engine can hold every part to (`feasibilityMode`): Healthy only, or no Critical. */
export const LOAD_LIMITS: readonly number[] = [70, 95];

/** `one famous lot takes 20% of all bids`: work on one key, which a store keeps in one place. */
const ONE_ITEM =
  /\b(?:one|a single|the (?:most popular|biggest|largest|busiest|hottest|top))\s(?:[\w-]+\s){1,3}(?:alone\s)?(?:takes?|gets?|receives?|accounts?\sfor|attracts?|draws?|makes?\sup|brings?(?:\sin)?)\s(?:in\s)?(?:about\s|up to\s|around\s|nearly\s)?$/i;
/** `only 10% of the requests are customers looking up a parcel`: words for reading, where the word itself is missing. */
const LOOKS = /\b(?:look(?:s|ing)?\s(?:up|at)|view(?:s|ing)?|brows(?:e|es|ing)|read-?only)\b/i;
const OF_REQUESTS = /^\s(?:of\s)?(?:all\s|the\s|our\s|these\s)*(?:requests?|traffic|calls?)\b/i;
/** Shares as people say them. */
const PARTS: Readonly<Record<string, number>> = {
  half: 50,
  third: 100 / 3,
  quarter: 25,
  fifth: 20,
  tenth: 10,
  thirds: 200 / 3,
  quarters: 75,
};
/** `goes up fivefold`, `nine out of ten`. */
const FOLD = 'two|three|four|five|six|seven|eight|nine|ten|twenty';

/** The work one piece takes, whoever does it: `8 ms to process one record`. */
const PER_ITEM =
  /\b(?:per|an?|one|each|every|single)\s(?:\w+\s){0,2}?(?:records?|rows?|messages?|items?|events?|files?|lines?|jobs?|scans?|entry|entries)\b/i;
const WORK = /\b(?:tak(?:es?|ing)|needs?|process(?:es|ing)?|handl(?:es?|ing)|work|cpu)\b/i;
/** Work that comes in one go: a nightly load, an import, a file drop. */
const IN_ONE_GO =
  /\b(?:night(?:ly|s)?|overnight|batch(?:es)?|bulk|import(?:s|ed)?|load(?:s|ed)?\b(?!\sis)|ingest\w*|daily|weekly|monthly|once an?|(?:every|each)\s(?:day|morning|evening|week|month))\b/i;
/** What has to be over when the time for such a load is. */
const LOADED =
  /\b(?:load(?:s|ed|ing)?|import\w*|ingest\w*|batch\w*|records?|rows|files?|window|jobs?|finish\w*|complet\w*|done|(?:all|them|these|they|it)\b.*\bprocessed)\b/i;
/** Words for data that goes to somebody: its size may be that of a call to an outside service. */
const SENT =
  /\b(?:sends?|sent|sending|posts?|posted|pushe[sd]|forward(?:s|ed)?|passe[sd]|deliver(?:s|ed)?)\b.*\bto\b/i;
/** Things with a size of their own, whatever the size of a request is. */
const FILES =
  /\b(?:images?|photos?|pictures?|thumbnails?|videos?|clips?|songs?|files?|documents?|pdfs?|media|uploads?|attachments?|assets?)\b/i;
/** What a system does to a piece of work that nobody waits for. A checkout is not a check. */
const FINISHES =
  /\b(?:check(?:s|ed|ing)?(?!\s?-?out)\b|(?:grad|process|stor|sav|index|updat|visibl|availabl|notif|alert|generat|analy[sz]|sync|appear|email|e-mail|scor|detect|answer|handl|flag|validat|verif|record|complet|finish|calculat|count|react|respon[ds]|repl(?:y|ies)|sent|sends?)\w*)/i;
/** Somebody gets something back. */
const ANSWERS = /\b(?:answer|respon|repl|page|screen|load|customer|user|visitor|see)\w*/i;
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
};
/** How often `every weekday evening` or `nightly` is in a month of 30 days and 4 weeks. */
const EVERY: Readonly<Record<string, number>> = {
  day: 30,
  daily: 30,
  night: 30,
  nightly: 30,
  morning: 30,
  afternoon: 30,
  evening: 30,
  weekday: 22,
  week: 4,
  weekly: 4,
  month: 1,
  monthly: 1,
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
  /** The whole sentence. */
  sentence: string;
  /** The text has work that comes in one go. */
  batch: boolean;
}

const CLAUSE = /[,;:]\s|\s(?:and|with|but|while|plus)\s|[.!?](?=\s|$)|\n/gi;
const SENTENCE_END = /^[.!?\n]/;

/** The sentence around a place in the text. A point inside a number or a name ends nothing. */
function sentenceAt(text: string, start: number, end: number): string {
  let from = 0;
  for (const { index } of text.slice(0, start).matchAll(/[.!?](?=\s)|\n/g)) from = index + 1;
  const stop = /[.!?](?=\s|$)|\n/.exec(text.slice(end));
  return text.slice(from, stop ? end + stop.index : text.length);
}

function around(text: string, start: number, end: number, batch = false): Around {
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
    sentence: sentenceAt(text, start, end),
    batch,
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

/** The same for words that may stand before the peak they belong to: `on Fridays we get 3 times that`. */
const ofPeakSentence = (near: Around): boolean =>
  ofPeak(near) ||
  ((PEAK.test(near.sentence) || isRise(near.sentence)) &&
    !/\b(?:hold|held|reserv|expir|session|retention|retain|process|deliver|within|report|backup|open)/i.test(
      near.clause,
    ));
/** How often something is, as an input: a number of peaks or of loads, or nothing at all. */
const oftenField = (near: Around): string | null =>
  ofPeakSentence(near) ? 'peaksPerMonth' : isLoad(near.sentence) ? 'batchRunsPerMonth' : null;

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const WORKDAYS = 22;
const dayIndex = (name: string): number => WEEK.indexOf(name.slice(0, 3).toLowerCase());
/** Which days of the week are named: a list, or a stretch such as `Monday to Friday`. */
function daysAMonth(words: string): number {
  const named = [...words.matchAll(new RegExp(DAY, 'gi'))].map((m) => dayIndex(m[0]));
  const [first = 0, last = 0] = named;
  if (named.length === 2 && /\b(?:to|through|until|till)\b|[-–]/i.test(words)) {
    const days = ((last - first + 7) % 7) + 1;
    return days === 5 && first === 0 ? WORKDAYS : days * 4;
  }
  return new Set(named).size * 4;
}

/** Words that say how often, whatever they mean exactly. */
const HOW_OFTEN = new RegExp(
  String.raw`\b(?:${DAY}s?|weekends?|weekdays?|holidays?|seasons?|year(?:s|ly)?|annual\w*|quarterly|fortnight\w*|every (?:other|second|third|few)|(?:once|twice|several times|sometimes|often|occasionally|now and then))\b|\bon\s(?!(?:normal|ordinary|usual|quiet|most|all)\b)(?:[a-z]+\s){1,2}days\b`,
  'i',
);
/** Whether the text says how often its traffic rises: then a usual number of peaks is no answer. */
export const saysHowOften = (text: string): boolean =>
  text
    .split(/[.!?](?=\s|$)|\n/)
    .some((s) => (isRise(s) || PEAK.test(s)) && HOW_OFTEN.test(s.replace(/\$[^,;]*/g, '')));

function rateFields({ clause, before, after, sentence }: Around): string[] {
  const peakBefore =
    /\b(?:peak|spik|surg|burst)\w*(?:\s+(?:traffic|load|rate|throughput))?(?:\s+(?:of|at|to|is|are|reach(?:es|ing)?|up|around|about))*\s*$/i;
  if (
    peakBefore.test(before) ||
    /^\s*(?:(?:at|during|in|on)\s+)?(?:the\s+)?(?:peak|spike|surge|burst)/i.test(after)
  ) {
    return [PEAK_RPS];
  }
  const [provider, limit] = [PROVIDER.test(clause), LIMIT.test(clause)];
  // `a bank that takes 400 ms and accepts 200 requests per second`: whose limit it is stands before the `and`.
  const theirs = (OUTSIDE.test(sentence) || PROVIDER.test(sentence)) && !US.test(clause);
  if (limit && (provider || theirs)) return ['rateLimitRps'];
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

/** The read share a percentage gives, when it says how much of the traffic only looks at something. */
function looks(percent: number, { clause, before, after }: Around): string | undefined {
  const all = percent >= 50 || /\b(?:only|just)\s(?:about\s)?$/i.test(before);
  return all && OF_REQUESTS.test(after) && LOOKS.test(clause) ? 'readShare' : undefined;
}
/** Whether a multiple is one of the traffic: said in its own clause, or of a rate given before it. */
function timesTraffic({ clause, after, sentence }: Around): boolean {
  if (PRICE.test(clause) || REPEATS.test(clause)) return false;
  // `and it doubles for 4 hours every evening` says how long, which only a peak has.
  const lasts = /^\s(?:for|during|in)\b/i.test(after) && /\b(?:hours?|minutes?)\b/i.test(after);
  return (
    (OF_THAT.test(after) || lasts) &&
    (TRAFFIC.test(sentence) || RATE.test(sentence) || LASTS.test(sentence))
  );
}

type Rule = {
  pattern: RegExp;
  /** Null when the words are no quantity after all. */
  read: (
    match: RegExpExecArray | RegExpMatchArray,
    near: Around,
  ) => Pick<Raw, 'value' | 'unit' | 'candidateFields'> | null;
  /** `450, 350 and 200 ms`: the numbers before it have its unit, and mean the same. */
  list?: true;
  /** Counts as the traffic only when nothing in the text gives it plainly: `40 orders a second` beside `2,000 RPS`. */
  soft?: true;
};
/** Whose time a number of milliseconds is. */
function timeFields({ clause, sentence }: Around): string[] {
  if (WORK.test(clause) && PER_ITEM.test(clause)) return ['itemWorkMs'];
  const taken = TAKES.test(clause);
  if (taken && (OUTSIDE.test(clause) || PROVIDER.test(clause))) return ['providerLatencyMs'];
  if (PROVIDER.test(clause)) return [];
  // `Three outside services are called: a rate check that takes 450 ms, …`
  const outside = OUTSIDE.test(sentence) || PROVIDER.test(sentence);
  return taken && outside && !OURS.test(clause) ? ['providerLatencyMs'] : ['maxLatencyMs'];
}

/** What a duration in seconds, of either spelling, describes. */
function durationFields(value: number, unit: string, near: Around): ReturnType<Rule['read']> {
  if (unit === 's' && timeFields(near)[0] === 'providerLatencyMs')
    return { value: tidy(value * 1000), unit: 'ms', candidateFields: ['providerLatencyMs'] };
  const latency =
    unit === 's' &&
    !PROVIDER.test(near.clause) &&
    /\b(?:latency|respon[ds]\w*|loads?|p\d{2})\b/i.test(near.clause);
  const peak = ofPeak(near);
  if (latency && !peak)
    return { value: tidy(value * 1000), unit: 'ms', candidateFields: ['maxLatencyMs'] };
  // `all of them must be loaded within 3 hours`, `a 2-hour window`: the time a load has.
  const window =
    near.batch &&
    !peak &&
    (/^[\s-]?window\b/i.test(near.after) ||
      /\b(?:within|no later than|in|in under|less than|at most|up to)\s+(?:about\s+|around\s+)?$/i.test(
        near.before,
      )) &&
    LOADED.test(near.clause) &&
    !PEOPLE.test(near.clause);
  if (window) return { value, unit: 's', candidateFields: ['batchWindowSec'] };
  // `graded within 5 minutes`: how late work may finish that nobody waits for.
  const deadline =
    !peak &&
    // `within 60 seconds` is a deadline only for work, never for an answer somebody waits for.
    (unit !== 's' || !ANSWERS.test(near.clause)) &&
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
const LOAD = String.raw`(?<!\bfiles?\s(?:of|with|containing|holding)\s(?:about\s|around\s|up to\s)?)${START}${SCALED}\s(?:(?!(?:per|an?|each|every|and|or)\b)[a-z-]+\s){0,3}?(records?|rows|lines|items|entries|transactions|events|messages|products|updates)\b(?!\s(?:per|an?|each|every)\s(?:second|minute|hour|day|file|user|customer))`;
/** Fewer than this in one go is no load to size a system for. */
const SMALLEST_LOAD = 1000;
/** Whether a sentence is about work that comes in one go. */
const isLoad = (sentence: string): boolean =>
  IN_ONE_GO.test(sentence) &&
  [...sentence.matchAll(new RegExp(LOAD, 'gi'))].some((m) => number(m[1], m[2]) >= SMALLEST_LOAD);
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
    // files of 2,000 records
    pattern: pattern(
      String.raw`(?<=\bfiles?\s(?:of|with|containing|holding)\s(?:about\s|around\s|up to\s)?)${SCALED}\s?(?:records?|rows|lines|items|entries)\b`,
    ),
    read: (m) => ({
      value: number(m[1], m[2]),
      unit: 'records',
      candidateFields: ['recordsPerFile'],
    }),
  },
  {
    list: true,
    pattern: pattern(String.raw`${START}${NUM}\s?(?:ms|msec|milliseconds?)${END}`),
    read: (m, near) => ({
      value: number(m[1]),
      unit: 'ms',
      // `every 150 ms` is an interval; `every page responds within 150 ms` is a target.
      candidateFields:
        /\bevery\s+$/i.test(near.before) ||
        /\b(?:time.?out|retry|retries|interval)\b/i.test(near.clause)
          ? []
          : timeFields(near),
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
      if (EVERY_PART.test(near.clause) && BUSY.test(near.clause) && AT_MOST.test(near.before))
        return {
          value: tidy(percent / 100),
          unit: 'ratio',
          candidateFields: LOAD_LIMITS.includes(percent) ? ['maxUtilisation'] : [],
        };
      if (ONE_ITEM.test(near.before) && percent <= 100)
        return { value: tidy(percent / 100), unit: 'ratio', candidateFields: ['hotKeyShare'] };
      const field = shareOf(percent, near, m[0].length)[0] ?? looks(percent, near);
      return {
        value: tidy((field === 'writeShare' ? 100 - percent : percent) / 100),
        unit: 'ratio',
        candidateFields: field === undefined ? [] : [field === 'writeShare' ? 'readShare' : field],
      };
    },
  },
  {
    // half of the requests are writes, two thirds are reads
    pattern: pattern(
      String.raw`\b(?:half|(?:a|one)[\s-](third|quarter|fifth|tenth)|two[\s-](thirds)|three[\s-](quarters))(?=\s(?:of\s)?(?:all\s|the\s|our\s|these\s)*(?:requests?|traffic|calls?|operations?|them|are)\b)`,
    ),
    read: (m, near) => {
      const percent = PARTS[(m[1] ?? m[2] ?? m[3] ?? 'half').toLowerCase()] ?? 50;
      const field = shareOf(percent, near, m[0].length)[0] ?? looks(percent, near);
      if (field === undefined) return null;
      return {
        value: tidy((field === 'writeShare' ? 100 - percent : percent) / 100),
        unit: 'ratio',
        candidateFields: [field === 'writeShare' ? 'readShare' : field],
      };
    },
  },
  {
    // goes up fivefold, a tenfold rise
    pattern: pattern(String.raw`\b(?:(${FOLD})|${NUM})[\s-]?fold\b`),
    read: (m, near) => ({
      value: m[1] ? (COUNT[m[1].toLowerCase()] ?? 2) : number(m[2]),
      unit: 'x',
      candidateFields:
        !PRICE.test(near.clause) && (TRAFFIC.test(near.sentence) || RATE.test(near.sentence))
          ? ['peakMultiplier']
          : [],
    }),
  },
  {
    // nine out of ten requests are reads, 9 in 10 requests only look
    pattern: pattern(
      String.raw`(?<![\w.,$])(${FOLD}|one|\d{1,3})\s(?:out of|in)(?:\severy)?\s(${FOLD}|\d{1,4})(?=\s(?:of\s)?(?:all\s|the\s|our\s)*(?:requests?|calls?|visits?)\b)`,
    ),
    read: (m, near) => {
      const count = (w = '') => COUNT[w.toLowerCase()] ?? Number(w);
      const percent = (count(m[1]) / count(m[2])) * 100;
      if (!(percent > 0 && percent <= 100)) return null;
      const field = shareOf(percent, near, m[0].length)[0] ?? looks(percent, near);
      return {
        value: tidy((field === 'writeShare' ? 100 - percent : percent) / 100),
        unit: 'ratio',
        candidateFields: field === undefined ? [] : [field === 'writeShare' ? 'readShare' : field],
      };
    },
  },
  {
    // twice every weekday, three times each Friday, every other day
    pattern: pattern(
      String.raw`\b(?:(once|twice|(?:${COUNTS}|\d{1,2})\stimes)\s(?:an?|per|every|each)|every\s(other|second))\s(weekday|working\sday|day|week|weekend|${DAY})\b`,
    ),
    read: (m, near) => {
      const field = oftenField(near);
      const word = (m[1] ?? '').toLowerCase().split(' ')[0] ?? '';
      const count = m[2]
        ? 0.5
        : word === 'once'
          ? 1
          : word === 'twice'
            ? 2
            : (COUNT[word] ?? Number(word));
      const unit = (m[3] ?? '').toLowerCase();
      const each = /^(?:weekday|working)/.test(unit) ? WORKDAYS : unit === 'day' ? 30 : 4;
      return field && count > 0
        ? { value: tidy(count * each), unit: 'perMonth', candidateFields: [field] }
        : null;
    },
  },
  {
    // on Fridays, on Friday afternoons, every Monday and Thursday, from Monday to Friday
    pattern: pattern(
      String.raw`\b(?:(?:every|each|on|at|from)\s)?${DAY}s?(?:(?:,\s|\s?[-–]\s?|,?\s(?:and|or|to|through|until|till)\s)(?:(?:every|on)\s)?${DAY}s?)*(?:\s(?:mornings?|afternoons?|evenings?|nights?))?\b`,
    ),
    read: (m, near) => {
      // One Friday is a date; Fridays, every Friday and Monday to Friday come back.
      const again =
        /^(?:every|each)\b|days\b|(?:morning|afternoon|evening|night)s\b|day\s?(?:[-–]|to|through|until|till)\s?/i;
      const field = again.test(m[0]) ? oftenField(near) : null;
      return field ? { value: daysAMonth(m[0]), unit: 'perMonth', candidateFields: [field] } : null;
    },
  },
  {
    // on weekdays, on working days, weekday evenings
    pattern: pattern(
      String.raw`\b(?:on|during|in)\s(?:the\s)?(?:weekdays|working\sdays|weekday\s(?:mornings|afternoons|evenings|nights))\b`,
    ),
    read: (_, near) => {
      const field = oftenField(near);
      return field === null
        ? null
        : { value: WORKDAYS, unit: 'perMonth', candidateFields: [field] };
    },
  },
  {
    // on the four busiest days of a month, eight evenings a month
    pattern: pattern(
      String.raw`\b(${COUNTS})\s(?:(?!(?:or|and|to|of|in)\b)[a-z]+\s){0,2}?(?:days?|evenings?|nights?|mornings?|weekends?)\s(?:an?|per|each|every|(?:of|in)\s(?:an?|the|each|every))\s(month|week)\b`,
    ),
    read: (m, near) => {
      const field = oftenField(near);
      const count = COUNT[(m[1] ?? '').toLowerCase()] ?? 0;
      return field && count >= 1
        ? {
            value: tidy(count * (PER_MONTH[(m[2] ?? 'm').charAt(0).toLowerCase()] ?? 1)),
            unit: 'perMonth',
            candidateFields: [field],
          }
        : null;
    },
  },
  {
    // between 4 and 6 in the afternoon, from 6 to 9 pm: how long the peak is
    pattern: pattern(
      String.raw`\b(?:between|from)\s(\d{1,2})(?::00)?\s?(am|pm)?\s(?:and|to|until|till)\s(\d{1,2})(?::00)?\s?(am\b|pm\b|o['’]clock\b|in\sthe\s(?:morning|afternoon|evening)\b)`,
    ),
    read: (m, near) => {
      const [from, to] = [Number(m[1]), Number(m[3])];
      if (from < 1 || to < 1 || from > 12 || to > 12 || !ofPeakSentence(near)) return null;
      const crosses = m[2] !== undefined && m[2].toLowerCase() !== (m[4] ?? '').toLowerCase();
      const hours = ((to % 12) - (from % 12) + 12) % 12 || 12;
      return {
        value: (crosses && to % 12 >= from % 12 ? hours + 12 : hours) * 3600,
        unit: 's',
        candidateFields: ['peakDurationSec'],
      };
    },
  },
  {
    // on 10 days a month, on the last 3 days of every month: how often, not how long
    pattern: pattern(
      String.raw`${START}${NUM}\s(?:busy\s)?(?:days?|evenings?|nights?|mornings?|weekends?)\s(?:an?|per|each|every|(?:of|in)\s(?:an?|the|each|every))\s(month|week)\b`,
    ),
    read: (m, near) => ({
      value: tidy(number(m[1]) * (PER_MONTH[(m[2] ?? 'm').charAt(0).toLowerCase()] ?? 1)),
      unit: 'perMonth',
      candidateFields: ofPeak(near)
        ? ['peaksPerMonth']
        : isLoad(near.sentence)
          ? ['batchRunsPerMonth']
          : [],
    }),
  },
  {
    // every part must stay healthy
    pattern: pattern(
      String.raw`\b(?:every|each|all)\s(?:\w+\s){0,2}?(?:parts?|components?)\s(?:of the \w+\s)?(?:must|should|has to|have to|needs? to)\s(?:always\s)?(?:stay|be|remain)\s(?:healthy|green)\b`,
    ),
    read: () => ({ value: 0.7, unit: 'ratio', candidateFields: ['maxUtilisation'] }),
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
        candidateFields: ofPeak(near)
          ? ['peaksPerMonth']
          : isLoad(near.sentence)
            ? ['batchRunsPerMonth']
            : [],
      };
    },
  },
  {
    // for 2 hours every weekday evening, 40 million records every night
    pattern: pattern(
      String.raw`\b(?:(nightly|daily|weekly|monthly)|(?:every|each)\s(?:(weekday|day|night|morning|afternoon|evening|week|month)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend)(?:\s(?:morning|afternoon|evening|night))?)\b`,
    ),
    read: (m, near) => {
      const value = EVERY[(m[1] ?? m[2] ?? 'week').toLowerCase()] ?? 4;
      const field = ofPeak(near)
        ? 'peaksPerMonth'
        : isLoad(near.sentence)
          ? 'batchRunsPerMonth'
          : null;
      return field === null ? null : { value, unit: 'perMonth', candidateFields: [field] };
    },
  },
  {
    pattern: pattern(String.raw`${START}${NUM}\s?(?:x|×|times)${END}`),
    read: (m, near) => ({
      value: number(m[1]),
      unit: 'x',
      candidateFields:
        ((PEAK.test(near.clause + near.previous) ||
          /\b(?:traffic|load|usual|normal|baseline)\b/i.test(near.clause)) &&
          !/\b(?:reads?|writes?|cheaper|faster|slower|cost|retry|retries)\b/i.test(near.clause)) ||
        timesTraffic(near)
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
      String.raw`\b(?:(doubl|tripl|quadrupl)(?:es?|ed|ing)|(twice|(?:${COUNTS})\stimes)(?=\s(?:the\s|as\s)?(?:usual|normal|average|much|many|high|traffic|load|higher|that|this|it)\b))\b`,
    ),
    read: (m, near) => {
      const word = (m[1] ?? m[2] ?? '').toLowerCase();
      return {
        value: TIMES[word.slice(0, 5)] ?? COUNT[word.split(' ')[0] ?? ''] ?? 2,
        unit: 'x',
        candidateFields:
          (TRAFFIC.test(near.clause) && !PRICE.test(near.clause)) || timesTraffic(near)
            ? ['peakMultiplier']
            : [],
      };
    },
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
  {
    // 3,000 scans per second: whatever they are called, they are what arrives
    soft: true,
    pattern: pattern(
      String.raw`${START}${SCALED}\s(?!(?:frames?|bits?|bytes?|[kmgt]i?b(?:ps)?|times?|words?|retries|met(?:er|re)s?|miles?|km|more|or|and|to|in|of|ms)\b)[a-z][a-z-]*(?:\s(?!(?:for|per|each|every|from)\b)[a-z]+){0,2}\s(?:per|an?|each|every)\ssecond\b`,
    ),
    read: (m, near) => ({
      value: number(m[1], m[2]),
      unit: 'rps',
      candidateFields: rateFields(near),
    }),
  },
  {
    // 40 million stock records, when they come in one go
    pattern: pattern(LOAD),
    read: (m, near) =>
      isLoad(near.sentence)
        ? {
            value: number(m[1], m[2]),
            unit: 'records',
            candidateFields: number(m[1], m[2]) >= SMALLEST_LOAD ? ['batchRecords'] : [],
          }
        : /^(?:record|row)/i.test(m[3] ?? '')
          ? { value: number(m[1], m[2]), unit: 'records', candidateFields: [] }
          : null,
  },
  {
    // 2 million payslips once a month: whether that is a load is for the model to say
    pattern: pattern(
      String.raw`${START}${SCALED}\s(?!(?:requests?|users?|visitors?|customers?|people|[kmgt]i?b|ms|times|dollars?|usd|seconds?|minutes?|hours?|days?)\b)(?:(?!(?:per|an?|each|every|and|or|in|of|to)\b)[a-z-]+\s){0,2}?[a-z-]{3,}s\b(?!\s(?:per|an?|each|every)\s(?:second|minute|hour))`,
    ),
    read: (m, near) =>
      IN_ONE_GO.test(near.sentence) && number(m[1], m[2]) >= SMALLEST_LOAD
        ? { value: number(m[1], m[2]), unit: 'records', candidateFields: [] }
        : null,
  },
];

/** `2-3k RPS` and `from 2,000 to 5,000 RPS`: the first number carries the unit of the second. */
const RANGE_START = new RegExp(`${START}\\$?${SCALED}\\s?(?:-|–|—|to)\\s?\\$?$`, 'i');

/** The numbers before `200 ms` in `450, 350 and 200 ms`. */
const LIST_BEFORE = new RegExp(
  String.raw`${START}${NUM}(?:,\s|,?\s(?:and|or|then)\s)(?=(?:${NUM}(?:,\s|,?\s(?:and|or|then)\s))*$)`,
  'gi',
);

/** `text` must already be NFC-normalised (`requirementTextSchema`). Input IDs follow the order in the text. */
export function parseQuantities(text: string): Quantity[] {
  const found: (Raw & { soft?: true })[] = [];
  const free = (start: number, end: number) =>
    found.every(({ span: [from, to] }) => end <= from || start >= to);

  const batch = text.split(/[.!?]\s|\n/).some(isLoad);

  for (const { pattern: source, read, soft, list } of RULES) {
    for (const match of text.matchAll(source)) {
      const [start, end] = [match.index, match.index + match[0].length];
      if (!free(start, end)) continue;
      const listed = list ? [...text.slice(0, start).matchAll(LIST_BEFORE)] : [];
      const near = around(text, listed[0]?.index ?? start, end, batch);
      const quantity = read(match, near);
      if (!quantity) continue;
      const percentile =
        quantity.unit === 'ms' && !quantity.candidateFields.includes('providerLatencyMs')
          ? percentileOf(near.clause)
          : {};
      for (const { index, 1: digits = '' } of listed) {
        if (!free(index, index + digits.length)) continue;
        const span: [number, number] = [index, index + digits.length];
        found.push({ span, ...quantity, value: number(digits), ...percentile });
      }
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
      const first = again && read(again, near);
      if (!first) continue;
      const length = lower[0].replace(/\s?(?:-|–|—|to)\s?\$?$/i, '').length;
      found.push({
        span: [lower.index, lower.index + length],
        ...first,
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

/** Whether a multiple in the text could be one of the traffic: not a number of attempts, copies or a comparison of cost. */
export function mayBePeak(text: string, span: readonly [number, number]): boolean {
  const { clause, after } = around(text, ...span);
  return OF_THAT.test(after) && !REPEATS.test(clause) && !PRICE.test(clause);
}
/** Whether a share in the text is one of all requests. */
export const isOfRequests = (text: string, [, end]: readonly [number, number]): boolean =>
  OF_REQUESTS.test(text.slice(end));

const BY_UNIT: Readonly<Record<string, readonly string[]>> = {
  ms: ['maxLatencyMs', 'providerLatencyMs', 'itemWorkMs'],
  rps: ['rps', 'rateLimitRps'],
  x: ['peakMultiplier'],
  s: ['peakDurationSec', 'asyncTargetSec', 'batchWindowSec'],
  perMonth: ['peaksPerMonth', 'batchRunsPerMonth'],
  ratio: ['readShare', 'hotKeyShare'],
  records: ['batchRecords', 'recordsPerFile'],
};
/**
 * The other inputs of the same unit. Words can say the same thing in endless ways, so what the rules here make of a
 * number is only the first guess: the model may say that it means one of these. It never sees a value or gives one.
 */
export const otherFields = ({
  unit,
  candidateFields,
  percentile,
}: Pick<Quantity, 'unit' | 'candidateFields' | 'percentile'>): string[] => {
  if (percentile !== undefined || candidateFields.includes(PEAK_RPS)) return [];
  // A share or a multiple that the words explain already has no second meaning.
  if ((unit === 'ratio' || unit === 'x') && candidateFields.length > 0) return [];
  return (BY_UNIT[unit] ?? []).filter((f) => !candidateFields.includes(f));
};

/** Units that make even a small number a figure somebody meant. */
const MEASURE =
  /^(?:[kmgt]i?b|ms|s|secs?|seconds?|mins?|minutes?|hours?|days?|weeks?|months?|%|percent|x|×|rps|vcpus?)$/i;
const LARGE = 100;

/**
 * The figures of a requirement that no rule above reads, with the word after them. A draft names them, because it is
 * not checked against them. Years, small counts and parts of a name are left out.
 */
export function unreadFigures(text: string): string[] {
  const read = parseQuantities(text).map((q) => q.span);
  const figure = new RegExp(
    String.raw`(?<![\w.,$/-])${NUM}(?:\s?(k|m|bn?|thousand|million|billion)\b)?(?![\w/]|[.,]\d)(?:\s?([a-z×%][\w-]*|%))?`,
    'gi',
  );
  return [...text.matchAll(figure)].flatMap((m) => {
    const [start, end] = [m.index, m.index + m[0].length];
    if (read.some(([from, to]) => start < to && end > from)) return [];
    if (/^(?:19|20)\d\d$/.test(m[1] ?? '') && m[2] === undefined) return [];
    const matters = number(m[1], m[2]) >= LARGE || MEASURE.test(m[3] ?? '');
    return matters ? [m[0].trim()] : [];
  });
}

/** The clauses of its sentence up to a figure, the nearest first: whose figure it is stands in one of them. */
export function wordsNear(text: string, [start, end]: readonly [number, number]): string[] {
  const own = around(text, start, end).clause;
  const before = sentenceAt(text, start, end).split(own)[0] ?? '';
  return [own, ...before.split(CLAUSE).reverse()].filter((w) => w.trim() !== '');
}

export interface OutsideCalls {
  /** Every response time given for somebody else's system, with the words that name it. */
  calls: {
    ms: number;
    words: string;
    span: [number, number];
    /** The text says that nobody waits for this one. */
    ignored?: true;
  }[];
  /** One is called after the other has answered. */
  sequential: boolean;
  /** Somebody waits for the answer. */
  awaited: boolean;
}
const ONE_BY_ONE =
  /\b(?:one after (?:another|the other)|in sequence|sequential(?:ly)?|one by one|in a row|one at a time|back to back)\b/i;
const WAITS = /\b(?:waits?|waiting|on screen)\b/i;
const NOBODY = /\b(?:nobody|no one|nothing|without|not|never|doesn't|don't)\b/i;

/** Who takes how long, and whether the time of one adds to the time of the next. */
export function outsideCalls(
  text: string,
  /** What was decided about each quantity; without it, what the words alone say. */
  decided?: readonly Pick<ParsedSpan, 'value' | 'span' | 'unit' | 'binding'>[],
): OutsideCalls {
  const times = decided
    ? decided
        .filter((s) => s.binding && 'field' in s.binding && s.binding.field === 'providerLatencyMs')
        .map((s) => ({ ...s, value: s.unit === 's' ? tidy(s.value * 1000) : s.value }))
    : parseQuantities(text).filter((q) => q.candidateFields.includes('providerLatencyMs'));
  const calls = times.map(({ value, span }) => {
    const { before } = around(text, ...span);
    const listed = before.trim() === '' ? sentenceAt(text, ...span) : before;
    const words = listed
      .split(new RegExp(String.raw`\s(?:that|which|who)\s|\s?${TAKES.source}`, 'i'))[0]!
      .replace(/^(?:\s|and\b|then\b|first\b|finally\b|,)+/i, '')
      .trim();
    const own = sentenceAt(text, ...span);
    const ignored = WAITS.test(own) && NOBODY.test(own);
    return { ms: value, words, span, ...(ignored ? { ignored } : {}) };
  });
  const sentences = text.split(/[.!?]\s|\n/);
  return {
    calls,
    sequential: calls.length > 1 && ONE_BY_ONE.test(text),
    awaited: calls.length > 0 && sentences.some((s) => WAITS.test(s) && !NOBODY.test(s)),
  };
}
