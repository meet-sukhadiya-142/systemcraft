import type { RenderedAnswer, RenderedSegment } from '@systemcraft/domain';
import { ExternalLink } from 'lucide-react';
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
      <p className="break-words whitespace-pre-line">
        {answer.segments.map((s, i) => {
          switch (s.kind) {
            case 'text':
              return <span key={i}>{s.text}</span>;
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
        })}
      </p>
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
