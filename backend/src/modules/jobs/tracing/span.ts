import { type Database, schema, type Tx, withTenant } from '@systemcraft/db';
import type { SpanAttrs, SpanKind } from '@systemcraft/domain';
import { eq } from 'drizzle-orm';

const { traceSpans } = schema;

// Module 08 §2.5: LLM and job-stage spans are inserted `open` before their work starts, so a crash always
// leaves a visible span; engine, gate, candidate and render spans are buffered and flushed every second or
// every 100 spans with one insert per workspace, and on shutdown.

export type SpanRow = typeof traceSpans.$inferInsert;

/** A job's trace ID shares the job ID's random part, so a job and its trace are found from each other. */
export const traceIdOf = (jobId: string) => `trc_${jobId.slice(4)}`;

/** Spans whose rows must exist before their work starts. */
export const SYNC_SPAN_KINDS: ReadonlySet<SpanKind> = new Set(['llm', 'job']);

export interface LlmSpanEnd {
  tokensIn?: number | null;
  tokensOut?: number | null;
  costMicroUsd?: number | null;
  costSource?: 'proxy' | 'usage_rates' | null;
  servedModel?: string | null;
  model?: string;
}

export interface SpanWriter {
  /** Inside the caller's (owning) transaction. */
  insertOpen(tx: Tx, row: SpanRow): Promise<void>;
  /** Ends an open span inside the caller's (owning) transaction. */
  end(
    tx: Tx,
    spanId: string,
    status: 'ok' | 'error',
    attrs: SpanAttrs | undefined,
    llm?: LlmSpanEnd,
  ): Promise<void>;
  /** A finished buffered span; written by the next flush under its workspace. */
  buffer(workspaceId: string, row: SpanRow): void;
  flush(): Promise<void>;
  /** Stops the timer and flushes what is left (shutdown phase `jobs`). */
  close(): Promise<void>;
}

interface Log {
  warn(obj: object, msg: string): void;
}

export function createSpanWriter(options: {
  db: Database | null;
  flushMs: number;
  maxSpans: number;
  log: () => Log;
}): SpanWriter {
  const pending: { workspaceId: string; row: SpanRow }[] = [];
  let timer: NodeJS.Timeout | null = null;
  let flushing: Promise<void> | null = null;

  const schedule = () => {
    if (timer || !options.db) return;
    timer = setTimeout(() => {
      timer = null;
      void writer.flush();
    }, options.flushMs);
    timer.unref();
  };

  const writer: SpanWriter = {
    async insertOpen(tx, row) {
      await tx.insert(traceSpans).values({ ...row, status: 'open', endedAt: null });
    },

    async end(tx, spanId, status, attrs, llm) {
      await tx
        .update(traceSpans)
        .set({
          status,
          endedAt: new Date(),
          ...(attrs ? { attrs } : {}),
          ...(llm
            ? {
                ...(llm.model === undefined ? {} : { model: llm.model }),
                tokensIn: llm.tokensIn ?? null,
                tokensOut: llm.tokensOut ?? null,
                costMicroUsd:
                  llm.costMicroUsd === null || llm.costMicroUsd === undefined
                    ? null
                    : BigInt(llm.costMicroUsd),
                costSource: llm.costSource ?? null,
                servedModel: llm.servedModel ?? null,
              }
            : {}),
        })
        .where(eq(traceSpans.id, spanId));
    },

    buffer(workspaceId, row) {
      if (!options.db) return;
      pending.push({ workspaceId, row });
      if (pending.length >= options.maxSpans) void writer.flush();
      else schedule();
    },

    async flush() {
      if (flushing) await flushing;
      const db = options.db;
      if (!db || pending.length === 0) return;
      const batch = pending.splice(0, pending.length);
      const byWorkspace = new Map<string, SpanRow[]>();
      for (const { workspaceId, row } of batch) {
        byWorkspace.set(workspaceId, [...(byWorkspace.get(workspaceId) ?? []), row]);
      }
      flushing = (async () => {
        for (const [workspaceId, rows] of byWorkspace) {
          try {
            await withTenant(db, workspaceId, (tx) =>
              tx.insert(traceSpans).values(rows).onConflictDoNothing(),
            );
          } catch (error) {
            // Buffered spans are evidence, not state: losing a batch is logged, never fatal.
            options.log().warn(
              {
                workspaceId,
                spans: rows.length,
                error: error instanceof Error ? error.message : 'unknown',
              },
              'trace span flush failed',
            );
          }
        }
      })();
      try {
        await flushing;
      } finally {
        flushing = null;
      }
    },

    async close() {
      if (timer) clearTimeout(timer);
      timer = null;
      await writer.flush();
    },
  };
  return writer;
}
