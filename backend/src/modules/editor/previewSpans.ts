import { createHash } from 'node:crypto';
import { type Executor, schema } from '@systemcraft/db';
import { BASE32_ALPHABET, ID_RANDOM_LENGTH, type PreviewSpans } from '@systemcraft/domain';
import { and, eq, isNotNull, max } from 'drizzle-orm';
import { newId } from '#core/ids.js';

const { traceSpans } = schema;

// CONTRACTS §5.5 `previewSpans` (A§12.4): stored as `trace_spans` (kind `engine`, `site: browser`) in
// the save's own transaction, so a `201` means they are durable. A span already stored for
// (project, editor session, seq) is skipped, so a retried batch is never duplicated; a gap or a
// dropped count is stored as one "preview evaluations not recorded" span, never silently.

/**
 * One trace per editor session: its ID is derived from the project and the session, so every batch of
 * a page load lands in the same trace.
 */
export function previewTraceId(projectId: string, editorSessionId: string): string {
  const digest = createHash('sha256').update(`${projectId}:${editorSessionId}`).digest();
  let id = 'trc_';
  for (let i = 0; i < ID_RANDOM_LENGTH; i++) id += BASE32_ALPHABET[digest[i]! & 31];
  return id;
}

export interface StoredPreviewSpans {
  /** Spans whose input matches the canonical run's but whose result hash differs (target: zero). */
  mismatches: number;
  /** Whether a gap span was stored for lost evaluations. */
  gap: boolean;
}

export async function storePreviewSpans(
  tx: Executor,
  projectId: string,
  batch: PreviewSpans,
  canonical: { inputHash: string; resultHash: string } | null,
  now: Date,
): Promise<StoredPreviewSpans> {
  const traceId = previewTraceId(projectId, batch.editorSessionId);
  const [last] = await tx
    .select({ seq: max(traceSpans.previewSeq) })
    .from(traceSpans)
    .where(
      and(
        eq(traceSpans.projectId, projectId),
        eq(traceSpans.editorSessionId, batch.editorSessionId),
        isNotNull(traceSpans.previewSeq),
      ),
    );
  const lastSeq = last?.seq ?? null;
  const expected = lastSeq === null ? 0 : lastSeq + 1;
  // A retried batch starts at or before the last stored span: that is a resend, not a gap.
  const missing = batch.fromSeq > expected ? batch.fromSeq - expected : 0;

  let mismatches = 0;
  const rows = batch.spans.map((span) => {
    const mismatch =
      canonical !== null &&
      span.inputHash === canonical.inputHash &&
      span.resultHash !== null &&
      span.resultHash !== canonical.resultHash;
    if (mismatch) mismatches += 1;
    const startedAt = new Date(span.startedAt);
    return {
      id: newId('spn'),
      projectId,
      traceId,
      kind: 'engine',
      name: 'preview.evaluate',
      startedAt,
      endedAt: new Date(startedAt.getTime() + span.durationMs),
      status: 'ok',
      attrs: {
        site: 'browser',
        inputHash: span.inputHash,
        resultHash: span.resultHash,
        durationMs: span.durationMs,
        ...(mismatch ? { mismatch: true } : {}),
      },
      editorSessionId: batch.editorSessionId,
      previewSeq: span.seq,
    } satisfies typeof traceSpans.$inferInsert;
  });
  if (rows.length > 0) await tx.insert(traceSpans).values(rows).onConflictDoNothing();

  const gap = batch.dropped > 0 || missing > 0;
  if (gap) {
    await tx.insert(traceSpans).values({
      id: newId('spn'),
      projectId,
      traceId,
      kind: 'engine',
      name: 'preview evaluations not recorded',
      startedAt: now,
      endedAt: now,
      status: 'error',
      attrs: { site: 'browser', dropped: batch.dropped, missing, fromSeq: batch.fromSeq },
      editorSessionId: batch.editorSessionId,
      previewSeq: null,
    });
  }
  return { mismatches, gap };
}
