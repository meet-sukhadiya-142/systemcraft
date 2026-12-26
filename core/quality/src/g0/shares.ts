// AIA-10 (module 11 §2.9): the percentages of a requirement that say how much of the traffic takes a side path (`2% of
// transactions are flagged`). They replace the table's estimates, so they are read by code, never by a model.

export interface StatedShare {
  /** 0 to 1. */
  value: number;
  /** Of every request, or only of the changes (orders, payments, submissions). */
  of: 'requests' | 'writes';
  /** The words that say so, up to the end of their clause. */
  words: string;
}

const SHARE = /(?<![\w.,$])(\d+(?:\.\d+)?)\s?(?:%|percent\b)\s*((?:of\s+)?[^.,;:!?\n%]{3,90})/gi;
/** Everybody who comes, whatever they do. */
const EVERYBODY =
  /^(?:of\s+)?(?:all\s+|the\s+|our\s+|these\s+)*(?:requests?|traffic|visits?|visitors?|users?|sessions?|calls?|customers?)\b/i;
/** Something has to happen to that part: `5% of users are admins` or `20% cheaper` is no path. */
const HAPPENS =
  /\b(?:(?:is|are|get|gets|be)\s+(?:\w+ly\s+)?\w+(?:ed|en|t)\b|flagged|rejected|need|needs|require|requires|become|becomes|lead|leads|end|ends|turn|turns|go|goes|place|places|buy|buys|pay|pays|order|book|books|search|searches|upload|uploads|trigger|triggers|fail|fails|send|sends|convert|converts)\b/i;
const OTHER =
  /\b(?:reads?|writes?|cach\w*|hits?|uptime|availab\w*|sla|utili[sz]\w*|cpu|memory|cheaper|faster|slower|discount|off|growth|grow\w*|margin|budget|cost\w*|peak\w*)\b/i;

export function statedShares(text: string): StatedShare[] {
  return [...text.matchAll(SHARE)].flatMap(([whole, digits = '', rest = '']): StatedShare[] => {
    const value = Number(digits) / 100;
    const clause = (rest.split(/\s(?:and|but|while|so|which means)\s/i)[0] ?? '').trim();
    if (!(value > 0 && value <= 1) || OTHER.test(clause) || !HAPPENS.test(clause)) return [];
    const words = `${whole.slice(0, whole.length - rest.length)}${clause}`
      .replace(/\s+/g, ' ')
      .trim();
    return [{ value, of: EVERYBODY.test(clause) ? 'requests' : 'writes', words }];
  });
}
