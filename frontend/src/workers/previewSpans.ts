import type { PreviewSpans } from '@systemcraft/domain';
import { randomUuid } from '@/shared/browser';

// CONTRACTS §5.5 `previewSpans` (A§12.4): the browser's preview evaluations since the last batch the
// server acknowledged. One random editor session per page load numbers its evaluations; a save sends
// at most 200 and clears them only after the `201`, so a retried save resends the same batch and the
// server skips spans it already stored. Spans that do not fit are counted as dropped, never hidden.

export const MAX_PREVIEW_SPANS = 200;

type Span = PreviewSpans['spans'][number];

// A real random ID on every page, also on plain HTTP (the VM), where crypto.randomUUID is missing.
const editorSessionId = randomUuid();

let nextSeq = 0;
/** The first sequence number the server has not acknowledged. */
let fromSeq = 0;
let spans: Span[] = [];
let dropped = 0;

/** Records one preview evaluation (called by the preview client for every worker reply). */
export function recordPreviewSpan(span: Omit<Span, 'seq'>) {
  // A dropped evaluation takes no sequence number, so the stored ones stay contiguous and the server
  // reports each loss once, through `dropped`.
  if (spans.length >= MAX_PREVIEW_SPANS) {
    dropped += 1;
    return;
  }
  spans.push({ ...span, seq: nextSeq++ });
}

/** The batch to send with the next save, or undefined when there is nothing new. */
export function takePreviewSpans(): PreviewSpans | undefined {
  if (spans.length === 0 && dropped === 0) return undefined;
  return { editorSessionId, fromSeq, spans: [...spans], dropped };
}

/** Clears what a `201` acknowledged; spans recorded while the save was in flight stay for the next. */
export function acknowledgePreviewSpans(batch: PreviewSpans) {
  const sent = new Set(batch.spans.map((s) => s.seq));
  spans = spans.filter((s) => !sent.has(s.seq));
  dropped = Math.max(0, dropped - batch.dropped);
  fromSeq = spans[0]?.seq ?? nextSeq;
}

/** For tests: start a fresh session state. */
export function resetPreviewSpans() {
  nextSeq = 0;
  fromSeq = 0;
  spans = [];
  dropped = 0;
}
