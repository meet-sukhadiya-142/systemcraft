import { type ArchitectureDoc, standInOf } from '@systemcraft/domain';

// AIA-10 (module 11 §2.9): how many companies outside the system a requirement names ("three outside bidders"), so that
// a design with fewer of them is noticed. Each one is a call to pay for (A§8.9). Only plain statements count: a missed
// one costs a check, a wrong one costs a model call and a false warning.

export type CompanyKind = 'payment' | 'third_party';
export interface NamedCompanies {
  kind: CompanyKind;
  count: number;
  /** The words of the requirement that say so. */
  words: string[];
}

const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER = String.raw`(?<![\w.,$-])(${WORDS.join('|')}|[2-9]|10)`;
const OUTSIDE = String.raw`(?:outside|external|third[\s-]party|partner)`;
/** Companies a system calls. Words that may as well name the system's own parts or users are left out. */
const COMPANY = String.raw`(bidders|providers|vendors|suppliers|carriers|couriers|airlines|insurers|acquirers|bureaus|banks)`;
const NAMED = new RegExp(
  String.raw`${NUMBER}\s(?:[\w-]+\s)?${OUTSIDE}\s(?:[\w-]+\s){0,2}?([a-z][a-z-]*[^\Ws]s)\b`,
  'gi',
);
const CALLED = new RegExp(String.raw`${NUMBER}\s(?:[\w-]+\s){0,2}?${COMPANY}\b`, 'gi');
const CALLS =
  /\b(?:asks?|calls?|quer(?:y|ies)|compares?|contacts?|checks?|sends?|fetch(?:es)?|gets?|integrates?|connects?|uses?|through|via|across|between)\b/i;
const PEOPLE =
  /^(?:users|customers|clients|teams|people|employees|developers|reviewers|visitors|buyers|sellers|members|tenants)$/i;
/** Drawn with a part of their own, or not a part of the design at all. */
const OTHER = /\b(?:e-?mail|mail|cloud|hosting|identity|login|internet)\b/i;
const PAYS = /\b(?:payment|card|billing|checkout|acquirers)\b/i;
/** Words that often repeat the same companies under another name. */
const LOOSE = /^(?:providers|vendors|suppliers|partners|companies|services|parties|systems|apis)$/i;

const countOf = (word: string): number => {
  const at = WORDS.indexOf(word.toLowerCase());
  return at === -1 ? Number(word) : at + 2;
};

export function namedCompanies(text: string): NamedCompanies[] {
  const found = new Map<number, { count: number; noun: string; words: string }>();
  for (const pattern of [NAMED, CALLED]) {
    for (const match of text.matchAll(pattern)) {
      const [words, number = '', noun = ''] = match;
      const sentence =
        text
          .slice(0, match.index)
          .split(/[.!?]\s|\n/)
          .at(-1) ?? '';
      if (PEOPLE.test(noun) || OTHER.test(words)) continue;
      if (pattern === CALLED && !CALLS.test(sentence)) continue;
      if (!found.has(match.index)) found.set(match.index, { count: countOf(number), noun, words });
    }
  }
  return (['payment', 'third_party'] as const).flatMap((kind) => {
    const ofKind = [...found.values()].filter((f) => PAYS.test(f.words) === (kind === 'payment'));
    // The same companies are often named twice, so one noun counts once, at its highest number.
    const nouns = new Map<string, (typeof ofKind)[number]>();
    for (const f of ofKind) {
      const key = f.noun.toLowerCase();
      if (f.count > (nouns.get(key)?.count ?? 0)) nouns.set(key, f);
    }
    const all = [...nouns.values()];
    const exact = all.filter((f) => !LOOSE.test(f.noun));
    const sum = exact.reduce((n, f) => n + f.count, 0);
    const loose = all.filter((f) => LOOSE.test(f.noun)).sort((a, b) => b.count - a.count)[0];
    const counted = loose && loose.count > sum ? [loose] : exact;
    const count = Math.max(sum, loose?.count ?? 0);
    return count === 0 ? [] : [{ kind, count, words: counted.map((f) => f.words) }];
  });
}

/** The kinds of outside company the design draws fewer of than the requirement names. */
export const missingCompanies = (
  text: string,
  { nodes }: Pick<ArchitectureDoc, 'nodes'>,
): (NamedCompanies & { drawn: number })[] =>
  namedCompanies(text).flatMap((named) => {
    const drawn = nodes.filter((n) => standInOf(n) && n.standsFor === named.kind).length;
    return drawn < named.count ? [{ ...named, drawn }] : [];
  });
