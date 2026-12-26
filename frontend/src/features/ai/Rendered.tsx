import type { RenderedAnswer, RenderedSegment } from '@systemcraft/domain';
import { ExternalLink } from 'lucide-react';
import { Fragment } from 'react';
import { explainRunNumber } from '@/features/results';
import { Popover, cn } from '@/shared/ui';

// AIA-FR-11 on screen: text is plain text, a figure opens the run it was read from, a citation names its card. Nothing
// here is markup from a model.

const chip =
  'mx-0.5 inline-flex items-center rounded-md border border-line bg-tile px-1.5 font-mono text-[0.92em] leading-5 text-text tabular-nums outline-none hover:border-accent/60 hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent';

function Metric({ segment }: { segment: Extract<RenderedSegment, { kind: 'metric' }> }) {
  const [from, to] = segment.links;
  if (!from) return <span className="font-mono">{segment.display}</span>;
  // A difference opens the option it is about, beside the one it is compared with.
  const open = () =>
    to
      ? explainRunNumber(to.runId, to.pointer, from.runId)
      : explainRunNumber(from.runId, from.pointer);
  return (
    <button
      type="button"
      className={chip}
      onClick={open}
      aria-label={`${segment.display}. ${to ? 'Explain this difference' : 'Explain this number'}`}
      title={to ? 'Explain this difference' : 'Explain this number'}
    >
      {segment.display}
    </button>
  );
}

/** Cards whose ID does not read as a name. */
const CARD_NAME: Readonly<Record<string, string>> = {
  apiGateway: 'API Gateway',
  cdn: 'CDN',
  'cdn-cacheable-reads': 'CDN for cacheable reads',
  nosql: 'NoSQL database',
  rdbms: 'Relational database',
};

export const cardName = (cardId: string) => {
  const known = CARD_NAME[cardId];
  if (known) return known;
  const words = cardId.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
};

function Citation({
  segment,
  number,
}: {
  segment: Extract<RenderedSegment, { kind: 'citation' }>;
  number: number;
}) {
  const host = URL.canParse(segment.sourceUrl) ? new URL(segment.sourceUrl).hostname : null;
  return (
    <Popover
      align="start"
      className="w-64 p-3 text-xs"
      trigger={
        <button
          type="button"
          aria-label={`Source ${number}: ${cardName(segment.cardId)}`}
          className="mx-px inline-flex h-4 min-w-4 -translate-y-0.5 items-center justify-center rounded bg-accent/12 px-1 text-[10px] font-medium text-accent outline-none hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-accent"
        >
          {number}
        </button>
      }
    >
      <p className="font-medium text-text">{cardName(segment.cardId)}</p>
      <p className="mt-0.5 text-muted">Reviewed knowledge card</p>
      {host && (
        <a
          href={segment.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-accent hover:underline"
        >
          Official source on {host} <ExternalLink className="size-3" aria-hidden />
        </a>
      )}
    </Popover>
  );
}

/** Numbers the sources in reading order; a source cited twice keeps its number. */
export function sourceNumbers(answers: readonly RenderedAnswer[]): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const s of answers.flatMap((a) => a.segments)) {
    if (s.kind === 'citation' && !numbers.has(s.factId)) numbers.set(s.factId, numbers.size + 1);
  }
  return numbers;
}

type Line = RenderedSegment[];
type Block =
  | { kind: 'text'; lines: Line[] }
  | { kind: 'title' | 'heading'; text: string }
  | { kind: 'list'; items: Line[] };

const BULLET = '• ';
/** A label at the start of a list item or line that is short enough to read as one. */
const LABEL = /^([^.:]{1,40}):(?= )/;

/** The words of a line without figures or sources; null when it has any. */
const wordsOf = (line: Line | undefined): string | null =>
  line && line.length > 0 && line.every((s) => s.kind === 'text')
    ? line.map((s) => s.text).join('')
    : null;

const isHeading = (line: Line | undefined): boolean => /^[^•]{1,40}:$/.test(wordsOf(line) ?? '');

/**
 * The layout of an answer (module 11 §2.10): "• " starts a list item, a short line ending in ":" is a heading, and a
 * short line above a heading is the title of its part. Anything else is a paragraph, so older answers look as before.
 */
export function blocksOf(segments: readonly RenderedSegment[]): Block[] {
  const lines: Line[] = [[]];
  for (const segment of segments) {
    if (segment.kind !== 'text') {
      lines.at(-1)!.push(segment);
      continue;
    }
    segment.text.split('\n').forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text !== '') lines.at(-1)!.push({ kind: 'text', text });
    });
  }
  const blocks: Block[] = [];
  let open = false;
  lines.forEach((line, index) => {
    const [first] = line;
    if (!first) {
      open = false;
      return;
    }
    const last = blocks.at(-1);
    const words = wordsOf(line);
    if (first.kind === 'text' && first.text.startsWith(BULLET)) {
      const rest = first.text.slice(BULLET.length);
      const item: Line = [
        ...(rest === '' ? [] : [{ kind: 'text' as const, text: rest }]),
        ...line.slice(1),
      ];
      if (open && last?.kind === 'list') last.items.push(item);
      else blocks.push({ kind: 'list', items: [item] });
    } else if (words !== null && isHeading(line)) {
      blocks.push({ kind: 'heading', text: words.slice(0, -1) });
    } else if (words !== null && /^[^•.:]{1,40}$/.test(words) && isHeading(lines[index + 1])) {
      blocks.push({ kind: 'title', text: words });
    } else if (open && last?.kind === 'text') last.lines.push(line);
    else blocks.push({ kind: 'text', lines: [line] });
    open = true;
  });
  return blocks;
}

function Inline({ line, numbers }: { line: Line; numbers: ReadonlyMap<string, number> }) {
  return line.map((s, i) => {
    switch (s.kind) {
      case 'text': {
        const label = i === 0 ? LABEL.exec(s.text)?.[0] : undefined;
        return (
          <span key={i}>
            {label && <strong className="font-semibold">{label}</strong>}
            {label ? s.text.slice(label.length) : s.text}
          </span>
        );
      }
      case 'metric':
        return <Metric key={i} segment={s} />;
      case 'citation':
        return <Citation key={i} segment={s} number={numbers.get(s.factId) ?? 0} />;
      case 'price':
        return (
          <a key={i} href={s.sourceUrl} target="_blank" rel="noreferrer" className={chip}>
            {s.display}
          </a>
        );
    }
  });
}

export function Rendered({
  answer,
  numbers = sourceNumbers([answer]),
  className,
}: {
  answer: RenderedAnswer;
  /** The numbers of a page with several texts and one list of sources. */
  numbers?: ReadonlyMap<string, number>;
  className?: string;
}) {
  return (
    <div className={cn('text-[13px] leading-6 text-text', className)}>
      <div className="space-y-2 break-words">
        {blocksOf(answer.segments).map((block, i) => {
          switch (block.kind) {
            case 'title':
              return (
                <h4 key={i} className="border-t border-line pt-3 text-sm font-semibold text-text">
                  {block.text}
                </h4>
              );
            case 'heading':
              return (
                <h5 key={i} className="pt-1 text-xs font-medium text-muted">
                  {block.text}
                </h5>
              );
            case 'list':
              return (
                <ul key={i} className="list-disc space-y-1.5 pl-4 marker:text-muted">
                  {block.items.map((item, n) => (
                    <li key={n}>
                      <Inline line={item} numbers={numbers} />
                    </li>
                  ))}
                </ul>
              );
            case 'text':
              return (
                <p key={i}>
                  {block.lines.map((line, n) => (
                    <Fragment key={n}>
                      {n > 0 && <br />}
                      <Inline line={line} numbers={numbers} />
                    </Fragment>
                  ))}
                </p>
              );
          }
        })}
      </div>
      {answer.withheldClaims > 0 && (
        <p className="mt-1 text-xs text-muted">
          {answer.withheldClaims === 1
            ? '1 statement was withheld because it could not be verified.'
            : `${answer.withheldClaims} statements were withheld because they could not be verified.`}
        </p>
      )}
    </div>
  );
}
