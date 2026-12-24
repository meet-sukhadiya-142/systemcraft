import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_PREVIEW_SPANS,
  acknowledgePreviewSpans,
  recordPreviewSpan,
  resetPreviewSpans,
  takePreviewSpans,
} from './previewSpans';

// CONTRACTS §5.5 previewSpans (A§12.4): one batch per save, cleared only after the 201.

const span = (i: number) => ({
  inputHash: `in-${i}`,
  resultHash: `out-${i}`,
  durationMs: 3,
  startedAt: '2026-12-24T10:00:00.000Z',
});

describe('preview spans batch', () => {
  beforeEach(() => resetPreviewSpans());

  it('sends nothing until an evaluation is recorded', () => {
    expect(takePreviewSpans()).toBeUndefined();
  });

  it('numbers evaluations and keeps what arrived during an in-flight save for the next batch', () => {
    recordPreviewSpan(span(0));
    recordPreviewSpan(span(1));
    const batch = takePreviewSpans()!;
    expect(batch).toMatchObject({ fromSeq: 0, dropped: 0 });
    expect(batch.spans.map((s) => s.seq)).toEqual([0, 1]);
    recordPreviewSpan(span(2));
    acknowledgePreviewSpans(batch);
    const next = takePreviewSpans()!;
    expect(next.fromSeq).toBe(2);
    expect(next.spans.map((s) => s.seq)).toEqual([2]);
    expect(next.editorSessionId).toBe(batch.editorSessionId);
  });

  it('keeps an unacknowledged batch, so a retried save resends the same spans', () => {
    recordPreviewSpan(span(0));
    const batch = takePreviewSpans()!;
    expect(takePreviewSpans()).toEqual(batch);
  });

  it(`counts evaluations beyond ${MAX_PREVIEW_SPANS} as dropped without breaking the sequence`, () => {
    for (let i = 0; i < MAX_PREVIEW_SPANS + 3; i++) recordPreviewSpan(span(i));
    const batch = takePreviewSpans()!;
    expect(batch.spans).toHaveLength(MAX_PREVIEW_SPANS);
    expect(batch.dropped).toBe(3);
    acknowledgePreviewSpans(batch);
    recordPreviewSpan(span(999));
    const next = takePreviewSpans()!;
    expect(next).toMatchObject({ fromSeq: MAX_PREVIEW_SPANS, dropped: 0 });
    expect(next.spans[0]!.seq).toBe(MAX_PREVIEW_SPANS);
  });
});
