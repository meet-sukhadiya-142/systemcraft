import type {
  ClaimSet,
  Fact,
  GroundingReport,
  IssuedClaim,
  PriceRef,
  RenderedAnswer,
  RenderedSegment,
} from '@systemcraft/domain';
import { type ClaimRun, readScalar } from './issue.js';
import { checkWords, deltaWords, display, metricName } from './words.js';

// A§2.6 step 2: accepted IDs become text. Values, direction words, prices and citations are read from stored
// records here; the model contributed only which claims to show and the qualitative sentences G6 and G7 let through.

export interface RenderInput {
  issued: readonly IssuedClaim[];
  runs: readonly ClaimRun[];
  facts: readonly Fact[];
  /** Display names of nodes and options by ID; an ID without one is shown as it is. */
  names?: Readonly<Record<string, string>>;
}

const text = (value: string): RenderedSegment => ({ kind: 'text', text: value });
const capitalise = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

/** A price from the snapshot with its origin, official URL and retrieval date. */
export const renderPrice = (price: PriceRef): RenderedSegment => ({
  kind: 'price',
  priceId: price.priceId,
  display: `$${price.unitPriceUsd} per ${price.unit}`,
  sourceUrl: price.sourceUrl,
  retrievedAt: price.retrievedAt,
  ...(price.origin === 'organiser_chart'
    ? { origin: price.origin, chartId: price.chartId }
    : { origin: price.origin, sku: price.sku }),
});

/** One claim as a sentence, or null when a stored value cannot be read: it is then withheld, never guessed. */
function renderClaim(claim: IssuedClaim, input: RenderInput): RenderedSegment[] | null {
  const name = (id: string) => input.names?.[id] ?? id;
  const read = ({ runId, pointer }: { runId: string; pointer: string }) => {
    const run = input.runs.find((r) => r.runId === runId);
    return run && readScalar(run.result, pointer);
  };
  const metric = (
    value: number | string,
    links: { runId: string; pointer: string }[],
  ): RenderedSegment => ({
    kind: 'metric',
    claimId: claim.claimId,
    display: display(value, claim.unit),
    links,
  });
  const { operand } = claim;

  if (operand.kind === 'delta') {
    const [from, to] = [read(operand.from), read(operand.to)];
    if (typeof from !== 'number' || typeof to !== 'number') return null;
    const links = [operand.from, operand.to];
    const subject = name(claim.optionId ?? claim.subject);
    const other = input.runs.find((r) => r.runId === operand.from.runId)?.optionId;
    const compared = other === undefined ? '' : ` compared with ${name(other)}`;
    if (from === to) {
      return [
        text(`${subject} has the same ${metricName(claim.metric)}${compared}: `),
        metric(to, links),
        text('.'),
      ];
    }
    const words = deltaWords(claim.metric, to > from ? 'higher' : 'lower');
    return [
      text(`${subject} ${words.before}`),
      metric(Math.abs(to - from), links),
      text(`${words.after}${compared}.`),
    ];
  }

  const value = read(operand);
  if (value === undefined) return null;
  const link = { runId: operand.runId, pointer: operand.pointer };
  // With several options, a component alone does not say whose figure it is.
  const owner = [
    ...(claim.optionId === undefined ? [] : [name(claim.optionId)]),
    ...(claim.subject === 'design' ? [] : [name(claim.subject)]),
  ].join(', ');
  const regime =
    claim.regime === undefined || claim.regime === 'baseline'
      ? ''
      : claim.regime === 'peak'
        ? ' at the peak'
        : ` in the ${claim.regime} period`;
  const start = `${owner === '' ? '' : `${owner}: `}${metricName(claim.metric)}${regime} is `;
  const sentence = [text(capitalise(start)), metric(value, [link])];
  if (claim.comparator !== 'meets' && claim.comparator !== 'violates') {
    return [...sentence, text('.')];
  }
  const target = { ...link, pointer: operand.pointer.replace(/\/actual$/, '/target') };
  const limit = read(target);
  if (limit === undefined) return null;
  return [
    ...sentence,
    text(`, which ${checkWords(claim.comparator)} the target of `),
    metric(limit, [target]),
    text('.'),
  ];
}

/** Accepted prose with the citations behind it; null if a fact is unknown to this call. */
export function renderCited(
  item: Pick<ClaimSet['notes'][number], 'text' | 'factIds'>,
  facts: readonly Fact[],
): RenderedSegment[] | null {
  const citations: RenderedSegment[] = [];
  for (const factId of new Set(item.factIds)) {
    const fact = facts.find((f) => f.factId === factId);
    if (!fact) return null;
    citations.push({ kind: 'citation', factId, cardId: fact.cardId, sourceUrl: fact.sourceUrl });
  }
  return [text(item.text), ...citations];
}

/**
 * The chosen claims whose figure the text before them has not shown yet. A check and a cost line can be the same number
 * of the same run, so figures are compared as they read, not by claim.
 */
export function unstated(
  claimIds: readonly string[],
  input: RenderInput,
  before: readonly RenderedSegment[],
): string[] {
  const figure = (segments: readonly RenderedSegment[]) =>
    segments.flatMap((s) =>
      s.kind === 'metric' ? [`${s.display} ${s.links.map((l) => l.runId).join()}`] : [],
    );
  const shown = new Set(figure(before));
  return claimIds.filter((id) => {
    const claim = input.issued.find((c) => c.claimId === id);
    const [value] = figure((claim && renderClaim(claim, input)) ?? []);
    if (value === undefined) return true;
    if (shown.has(value)) return false;
    shown.add(value);
    return true;
  });
}

/** The claims in the order they were issued, then the notes. Pros and cons are rendered per option by the report. */
export function renderAnswer(
  { accepted, withheld }: Pick<GroundingReport, 'accepted' | 'withheld'>,
  input: RenderInput,
  origin: RenderedAnswer['origin'],
): RenderedAnswer {
  const chosen = new Set(accepted.claimIds);
  const parts = [
    ...input.issued.filter((c) => chosen.has(c.claimId)).map((c) => renderClaim(c, input)),
    ...accepted.notes.map((note) => renderCited(note, input.facts)),
  ];
  const shown = parts.filter((part) => part !== null);
  return {
    segments: shown.flatMap((part, index) => (index === 0 ? part : [text(' '), ...part])),
    withheldClaims: withheld.length + parts.length - shown.length,
    origin,
  };
}
