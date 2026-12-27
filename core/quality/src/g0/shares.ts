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

const COMES_FROM =
  /(?<![\w.,$])(\d+(?:\.\d+)?)\s?(?:%|percent\b)\s(?:of\s)?(?:all\s|the\s|our\s)*(?:requests?|traffic|calls?|visits?)\s(?:(?:come|comes|is|are|made|sent)\s)*(?:from|by)\s([^.,;:!?\n%]{3,60})/gi;

/** How much of the traffic one kind of people makes: `5% of the requests come from teachers`. */
export const peopleShares = (text: string): { value: number; words: string }[] =>
  [...text.matchAll(COMES_FROM)].flatMap(([, digits = '', words = '']) => {
    const value = Number(digits) / 100;
    return value > 0 && value < 1 ? [{ value, words: words.trim() }] : [];
  });

const MESSAGE = String.raw`(?:e-?mails?|e-?mailed|newsletters?|notif\w+|alerts?|messages?|sms)`;
const EACH_ONE = new RegExp(
  [
    // every bid is confirmed by email, each order sends a notification
    String.raw`\b(?:every|each|all)\b[^.;\n]{0,80}\b(?:by|an?|per|via|gets?|sends?|sent)\s(?:[\w-]+\s)?${MESSAGE}\b`,
    // every alert must be delivered
    String.raw`\b(?:every|each|all)\s(?:[\w-]+\s)?${MESSAGE}\s(?:must|has to|have to|is|are|should)\s(?:be\s)?(?:delivered|sent)\b`,
    // an email goes out for every bid
    String.raw`\b${MESSAGE}\b[^.;\n]{0,40}\b(?:for|on|after) (?:every|each|all)\b`,
  ].join('|'),
  'i',
);
const SENDER = new RegExp(
  String.raw`\b(?:sends?|sending|delivers?)\s(?:[\w-]+\s){0,4}${MESSAGE}\b`,
  'i',
);

/** Whether messages are what the system is for, or go out for everything that happens. Else only some work sends one. */
export const messagesAreTheWork = (text: string): boolean =>
  EACH_ONE.test(text) || SENDER.test(text.split(/[.!?](?=\s|$)|\n/)[0] ?? '');

const MEDIA =
  /\b(?:images?|photos?|pictures?|thumbnails?|videos?|clips?|songs?|episodes?|documents?|pdfs?|media)\b/i;
const MOST = /\b(?:most|mostly|mainly|the majority)\b/i;
const OPENED =
  /\b(?:fetch\w*|open\w*|show\w*|view\w*|watch\w*|play\w*|stream\w*|download\w*|load\w*|get|are|is)\b/i;
/** `most of them fetch a video` gives no number. Proposed, marked as assumed (row 13). */
const MOSTLY = 0.8;

/** How much of the reading opens a file: the share the text gives, a usual one for `most`, or null. */
export function filesOpened(
  text: string,
  spans: readonly { value: number; unit: string; span: [number, number] }[],
  readShare: number,
): { value: number; stated: boolean } | null {
  for (const clause of text.matchAll(/[^.!?;\n]+/g)) {
    const [from, to] = [clause.index, clause.index + clause[0].length];
    const parts = [...clause[0].matchAll(/[^,]+/g)].map((p) => ({
      at: from + p.index,
      words: p[0],
    }));
    for (const { at, words } of parts) {
      if (!MEDIA.test(words) || !OPENED.test(words)) continue;
      const share = spans.find(
        (s) =>
          s.unit === 'ratio' && s.span[0] >= at && s.span[1] <= Math.min(to, at + words.length),
      );
      // A share of every request, of which only the reads can open a file.
      if (share && readShare > 0 && share.value > 0)
        return { value: Math.min(1, share.value / readShare), stated: true };
      if (MOST.test(words)) return { value: MOSTLY, stated: false };
    }
  }
  return null;
}
