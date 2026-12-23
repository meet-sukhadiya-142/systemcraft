import { schema, type Executor, type Tx } from '@systemcraft/db';
import { type JobEvent, jobEventSchema } from '@systemcraft/domain';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';

const { jobEvents, jobs } = schema;

// Module 08 §2.4: events are validated against `JobEvent` before they are stored, so raw model text can never
// be streamed, and numbered by one counter per job (`jobs.last_seq`) in the transaction that inserts them.

interface Log {
  warn(obj: object, msg: string): void;
}

export interface Events {
  /**
   * Appends one event inside the caller's (owning or finalising) transaction and returns its `seq`; an
   * invalid event is dropped and logged by type and issue path only, never by content.
   */
  append(
    tx: Tx,
    jobId: string,
    attempt: number,
    type: string,
    data: unknown,
  ): Promise<number | null>;
  /** Stored events with `seq > after`, oldest first. */
  since(db: Executor, jobId: string, after: number, limit?: number): Promise<JobEvent[]>;
  /** The latest `stage` and `progress` events of each job, for the job read model and the trace list. */
  latest(
    db: Executor,
    jobIds: string[],
  ): Promise<
    Map<string, { stage: string | null; progress: { done: number; total: number | null } | null }>
  >;
}

export function createEvents(log: () => Log): Events {
  return {
    async append(tx, jobId, attempt, type, data) {
      const parsed = jobEventSchema.safeParse({ type, seq: 1, data });
      if (!parsed.success) {
        log().warn(
          {
            jobId,
            type,
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.join('/'),
              code: issue.code,
            })),
          },
          'invalid job event dropped',
        );
        return null;
      }
      const [row] = await tx
        .update(jobs)
        .set({ lastSeq: sql`${jobs.lastSeq} + 1` })
        .where(eq(jobs.id, jobId))
        .returning({ seq: jobs.lastSeq });
      if (!row) throw new Error(`job ${jobId} is not visible to this transaction`);
      await tx.insert(jobEvents).values({
        jobId,
        seq: row.seq,
        attempt,
        type: parsed.data.type,
        payload: parsed.data.data,
      });
      return row.seq;
    },

    async since(db, jobId, after, limit = 1000) {
      const rows = await db
        .select({ seq: jobEvents.seq, type: jobEvents.type, payload: jobEvents.payload })
        .from(jobEvents)
        .where(and(eq(jobEvents.jobId, jobId), gt(jobEvents.seq, after)))
        .orderBy(asc(jobEvents.seq))
        .limit(limit);
      const events: JobEvent[] = [];
      for (const row of rows) {
        // Stored rows were validated on append; a row that no longer parses (a schema change) is skipped.
        const parsed = jobEventSchema.safeParse({
          type: row.type,
          seq: row.seq,
          data: row.payload,
        });
        if (parsed.success) events.push(parsed.data);
      }
      return events;
    },

    async latest(db, jobIds) {
      const out = new Map<
        string,
        { stage: string | null; progress: { done: number; total: number | null } | null }
      >();
      if (jobIds.length === 0) return out;
      const rows = await db
        .selectDistinctOn([jobEvents.jobId, jobEvents.type], {
          jobId: jobEvents.jobId,
          type: jobEvents.type,
          seq: jobEvents.seq,
          payload: jobEvents.payload,
        })
        .from(jobEvents)
        .where(
          and(inArray(jobEvents.jobId, jobIds), inArray(jobEvents.type, ['stage', 'progress'])),
        )
        .orderBy(jobEvents.jobId, jobEvents.type, desc(jobEvents.seq));
      for (const row of rows) {
        const entry = out.get(row.jobId) ?? { stage: null, progress: null };
        const parsed = jobEventSchema.safeParse({
          type: row.type,
          seq: row.seq,
          data: row.payload,
        });
        if (parsed.success && parsed.data.type === 'stage') entry.stage = parsed.data.data.stage;
        if (parsed.success && parsed.data.type === 'progress') {
          entry.progress = { done: parsed.data.data.done, total: parsed.data.data.total };
        }
        out.set(row.jobId, entry);
      }
      return out;
    },
  };
}
