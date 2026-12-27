import type { CatalogBundle } from '@systemcraft/domain';

// G6 (A§2.6, module 11 §2.8): model prose is qualitative. Numbers, sizes, directions of a metric, verdicts, URLs and
// references are inserted by code from checked claims, so any of them in the text withholds the item.

/** Service and protocol names whose digits are part of the name, besides those generated from the catalog. */
const FIXED_NAMES = ['S3', 'EC2', 'HTTP/2', 'L4', 'L7'];

const IDENTIFIER = /[A-Za-z][\w./-]*\d[\w-]*/g;

/** Identifiers containing digits in the catalog's labels, plus the caller's own IDs (the design's node IDs). */
export const allowList = (
  catalog: Pick<CatalogBundle, 'variants'>,
  ids: readonly string[] = [],
): string[] => [
  ...new Set([
    ...FIXED_NAMES,
    ...catalog.variants.flatMap(({ id, label }) => `${id} ${label}`.match(IDENTIFIER) ?? []),
    ...ids.filter((id) => /^[A-Za-z][\w-]*\d[\w-]*$/.test(id)),
  ]),
];

export type ProseCode =
  'url' | 'reference_syntax' | 'raw_number' | 'number_word' | 'metric_direction' | 'verdict';

const METRIC = String.raw`(?:costs?|bills?|prices?|spend(?:ing)?|latency|latencies|response times?|throughput|capacity|utili[sz]ation|load(?! balanc))`;
const words = (source: string): RegExp => new RegExp(String.raw`\b(?:${source})\b`, 'i');

const RULES: readonly [ProseCode, RegExp][] = [
  ['url', /:\/\/|\bwww\.|\b[\w-]+\.(?:com|org|net|io|dev|aws)\b/i],
  [
    'reference_syntax',
    /\{\{|\}\}|\[\[|\]\]|\b(?:eng|cmp|kb):|(?:^|\s)\/(?:regimes|cost|ceilings|verdict)\b/i,
  ],
  ['raw_number', /[\p{N}$€£¥%‰]/u],
  [
    'number_word',
    words(
      String.raw`doubl(?:e|es|ed|ing)|half|halv(?:e|es|ed|ing)|twice|thrice|tripl(?:e|es|ed|ing)|quadrupl(?:e|es|ed|ing)|\w+fold|dozens?|hundreds?|thousands?|millions?|billions?|per ?cent|orders? of magnitude|(?:several|many|a few) times|a fraction of|(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety)[\s-]+(?:times|milliseconds?|seconds?|minutes?|hours?|dollars?|cents?|requests?|thirds?|quarters?)`,
    ),
  ],
  [
    'metric_direction',
    words(
      String.raw`cheap(?:er|est)|(?:more|less|most|least) expensive|sav(?:e|es|ed|ings?)|fast(?:er|est)|slow(?:er|est)|quick(?:er|est)|outperforms?|(?:higher|lower|highest|lowest|less|more|greater|smaller|bigger|larger|reduc\w+|increas\w+|decreas\w+|cuts?|cutting|rais\w+|lowers|lowering|doubl\w+|improv\w+)\s+(?:\w+\s+){0,3}?${METRIC}|${METRIC}\s+(?:\w+\s+){0,3}?(?:higher|lower|less|more|rises?|falls?|drops?|grows?|increases?|decreases?)|costs?\s+(?:less|more)`,
    ),
  ],
  [
    'verdict',
    words(
      String.raw`feasible|infeasible|unfeasible|recommend(?:s|ed|ation)?|optimal|winn(?:er|ing)|wins|(?:best|worst|better|right|ideal|preferred) (?:option|choice|design|solution|one)|(?:meets?|miss(?:es)?|violat(?:es?|ing)|satisf(?:y|ies)|exceeds?|within|over|under) (?:the |your |its |all )*(?:monthly |latency |throughput )*(?:budgets?|targets?|constraints?|limits?|slo)|you should (?:choose|pick|use|switch|move)`,
    ),
  ],
];

/** The first rule the text breaks, or null. `names` are the identifiers allowed to contain digits. */
export function proseProblem(text: string, names: readonly string[]): ProseCode | null {
  // NFKC first, so full-width digits, superscripts and fractions are digits too.
  let plain = text
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '')
    // An idiom for a trade-off, not a statement about money.
    .replace(/\bat the (?:cost|price|expense) of\b/gi, 'against');
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    plain = plain.replace(new RegExp(`(?<![\\w./-])${literal}(?![\\w/-]|\\.\\w)`, 'g'), 'name');
  }
  return RULES.find(([, rule]) => rule.test(plain))?.[0] ?? null;
}
