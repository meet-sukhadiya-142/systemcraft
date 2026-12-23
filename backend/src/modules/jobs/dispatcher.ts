import { schema, withSystem } from '@systemcraft/db';
import { jobInputSchema } from '@systemcraft/domain';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { JobsCore } from './core.js';
import { queueOf } from './kinds.js';
import type { JobQueue } from './queue.js';

const { jobs } = schema;

// Module 08 §2.3 "Dispatcher": the jobs row is the transactional outbox. Every loop (2 s) and on each
// wake-up, undispatched queued jobs are sent and marked. A crash between commit and send leaves the row
// undispatched, so the next loop sends it; a crash between send and mark re-sends, which the queue's
// singleton key absorbs (and the claim is idempotent anyway).

/** One message per attempt: a requeued job gets a new key, so a dead attempt's message never blocks it. */
export const dispatchKey = (jobId: string, attempt: number) => `${jobId}:${attempt + 1}`;

export interface Dispatcher {
  tick(): Promise<number>;
  start(): void;
  stop(): Promise<void>;
}

export function createDispatcher(core: JobsCore, queue: JobQueue): Dispatcher {
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<number> | null = null;
  let again = false;
  let stopped = false;

  async function once(): Promise<number> {
    return withSystem(core.db, async (tx) => {
      const due = await tx
        .select({ id: jobs.id, input: jobs.input, priority: jobs.priority, attempt: jobs.attempt })
        .from(jobs)
        .where(and(eq(jobs.status, 'queued'), isNull(jobs.dispatchedAt)))
        .orderBy(desc(jobs.priority), asc(jobs.createdAt))
        .limit(50)
        .for('update', { skipLocked: true });
      if (due.length === 0) return 0;
      for (const job of due) {
        const input = jobInputSchema.parse(job.input);
        await queue.send(queueOf(input), job.id, dispatchKey(job.id, job.attempt), job.priority);
      }
      await tx
        .update(jobs)
        .set({ dispatchedAt: sql`now()` })
        .where(
          inArray(
            jobs.id,
            due.map((job) => job.id),
          ),
        );
      return due.length;
    });
  }

  const dispatcher: Dispatcher = {
    async tick() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let sent = 0;
        try {
          do {
            again = false;
            sent += await once();
          } while (again && !stopped);
        } catch (error) {
          core
            .log()
            .warn(
              { error: error instanceof Error ? error.message : 'unknown' },
              'job dispatch failed; retrying on the next loop',
            );
        } finally {
          running = null;
        }
        return sent;
      })();
      return running;
    },
    start() {
      core.onWake(() => void dispatcher.tick());
      const loop = () => {
        if (stopped) return;
        void dispatcher.tick().finally(() => {
          if (!stopped) timer = setTimeout(loop, core.timings.dispatchIntervalMs).unref();
        });
      };
      loop();
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (running) await running;
    },
  };
  return dispatcher;
}
