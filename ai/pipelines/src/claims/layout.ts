import type { Fact, GroundingReport, RenderedAnswer, RenderedSegment } from '@systemcraft/domain';
import { renderCited } from './render.js';

// AIA-12 (module 11 §2.10): how an answer is laid out. The answer comes first, in at most two sentences; figures and
// advice follow as short lists. It is plain text: a line ending in ":" is a heading and "• " starts a list item, so it
// also reads well where nothing styles it. Only the order and the line breaks are decided here, never the words.

const text = (value: string): RenderedSegment => ({ kind: 'text', text: value });

/** Splits rendered text into its sentences, each with its own figures and citations. */
export function sentencesOf(segments: readonly RenderedSegment[]): RenderedSegment[][] {
  const out: RenderedSegment[][] = [];
  let current: RenderedSegment[] = [];
  const end = () => {
    if (current.length > 0) out.push(current);
    current = [];
  };
  for (const segment of segments) {
    if (segment.kind !== 'text') {
      current.push(segment);
      continue;
    }
    // A sentence ends at a full stop followed by a space; "sql.small" and "3.5" have none.
    segment.text.split(/(?<=[.?!])\s+/).forEach((piece, index) => {
      if (index > 0) end();
      const last = current.at(-1);
      const starts = current.length === 0;
      const closed = last?.kind === 'text' && /[.?!]$/.test(last.text);
      if (closed && /^\s/.test(piece)) end();
      const value = starts || (closed && /^\s/.test(piece)) ? piece.trimStart() : piece;
      if (value !== '') current.push(text(value));
    });
  }
  end();
  return out;
}

const words = (sentence: readonly RenderedSegment[] | undefined): string | null =>
  sentence?.every((s) => s.kind === 'text') ? sentence.map((s) => s.text).join('') : null;

/** "The largest cost is Redis." and "Redis: monthly cost is …" are one point, so they share an item. */
function points(sentences: readonly RenderedSegment[][]): RenderedSegment[][] {
  const out: RenderedSegment[][] = [];
  for (const sentence of sentences) {
    const before = words(out.at(-1));
    const [first] = sentence;
    // "This design, Redis: monthly cost is …" is about Redis too.
    const owner = first?.kind === 'text' ? /^(.+?): /.exec(first.text)?.[1] : undefined;
    const subject = owner?.split(', ').at(-1);
    const follows = first?.kind === 'text' && /\bthat part\b/i.test(first.text);
    if (before && subject && before.endsWith(` ${subject}.`)) {
      out[out.length - 1] = [text(`${before} `), ...sentence];
    } else if (follows && out.length > 0) {
      out[out.length - 1] = [...(out.at(-1) ?? []), text(' '), ...sentence];
    } else out.push(sentence);
  }
  return out;
}

/** Sentences as one list under a title. */
export const listOf = (title: string, segments: readonly RenderedSegment[]): RenderedSegment[] =>
  list(title, points(sentencesOf(segments)));

const list = (title: string, items: readonly RenderedSegment[][]): RenderedSegment[] =>
  items.length === 0
    ? []
    : [text(`${title}:`), ...items.flatMap((item) => [text('\n• '), ...item])];

/** The title of the failed checks an answer would otherwise leave out. */
export const MISSED = 'Targets this design misses';

/** Sections one under the other, with an empty line between them. */
export const sections = (parts: readonly (readonly RenderedSegment[])[]): RenderedSegment[] =>
  parts.filter((p) => p.length > 0).flatMap((p, i) => (i === 0 ? [...p] : [text('\n\n'), ...p]));

const joined = (sentences: readonly RenderedSegment[][]): RenderedSegment[] =>
  sentences.flatMap((s, i) => (i === 0 ? s : [text(' '), ...s]));

type Notes = GroundingReport['accepted']['notes'];

/** The model's notes as list items, by what they are; one whose fact is unknown is dropped and counted. */
export function noteLists(
  notes: Notes,
  facts: readonly Fact[],
  titles: { explain: string; consider: string },
): { segments: RenderedSegment[]; dropped: number } {
  const items = (kind: Notes[number]['kind']) =>
    notes
      .filter((n) => n.kind === kind)
      .flatMap((n) => {
        const rendered = renderCited(n, facts);
        return rendered ? [rendered] : [];
      });
  const [explain, consider] = [items('explain'), items('consider')];
  return {
    segments: sections([list(titles.explain, explain), list(titles.consider, consider)]),
    dropped: notes.length - explain.length - consider.length,
  };
}

/**
 * One answer. `decided` is what code concluded, `context` what it says about the design in general and `figures` the
 * chosen claims. When code has decided nothing, the model's first note is the answer: its prompt asks for it there.
 */
export function layOut(parts: {
  decided: readonly RenderedSegment[];
  context: readonly RenderedSegment[];
  figures: readonly RenderedSegment[];
  /** Failed checks the rest does not state. They come before anything the model adds. */
  missed?: readonly RenderedSegment[];
  notes: Notes;
  facts: readonly Fact[];
}): Pick<RenderedAnswer, 'segments'> & { dropped: number } {
  const first = parts.decided.length === 0 ? parts.notes[0] : undefined;
  const opening = first ? renderCited(first, parts.facts) : null;
  // Without a usable note, what code says about the design has to be the answer.
  const decided = sentencesOf(opening || parts.decided.length > 0 ? parts.decided : parts.context);
  // The conclusion: the first sentence, and a second one while it is still words rather than a figure.
  const lead = decided.slice(
    0,
    decided.slice(0, 2).every((s) => s.every((x) => x.kind === 'text')) ? 2 : 1,
  );
  const rest = noteLists(first ? parts.notes.slice(1) : parts.notes, parts.facts, {
    explain: first ? 'More detail' : 'Why',
    consider: 'Worth considering',
  });
  return {
    segments: sections([
      opening ?? joined(lead),
      list(
        'What the numbers show',
        points([
          ...decided.slice(lead.length),
          ...(opening || parts.decided.length > 0 ? sentencesOf(parts.context) : []),
          ...sentencesOf(parts.figures),
        ]),
      ),
      listOf(MISSED, parts.missed ?? []),
      rest.segments,
    ]),
    dropped: rest.dropped + (first && !opening ? 1 : 0),
  };
}
