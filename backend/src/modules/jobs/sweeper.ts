import { schema, type Tx, withSystem } from '@systemcraft/db';
import { and, eq, lte, ne, sql } from 'drizzle-orm';
import type { JobsCore } from './core.js';
import { finaliseLocked, forcedEnd, reservationsUnknown, systemAppender } from './ownership.js';
import type { RunningAttempt } from './runner.js';

const { jobs } = schema;

// Module 08 §2.3 "Sweeper" and "Boot reclaim": idempotent SQL in system mode. An expired lease (a lease never
// outlives its attempt deadline) is requeued while an attempt is left, otherwise finalised; requeue and
// finalisation revoke the lease in the same UPDATE. A dead attempt's open reservations become `unknown`.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Requeues or finalises one locked, abandoned running job; returns true when it published events. */
async function recover(
  core: JobsCore,
  tx: Tx,
  job: { id: string; attempt: number; deadlineReached: boolean },
): Promise<boolean> {
  await reservationsUnknown(tx, job.id, job.attempt);
  if (job.attempt < 2) {
    await tx
      .update(jobs)
      .set({ status: 'queued', leaseOwner: null, leaseExpiresAt: null, dispatchedAt: null })
      .where(eq(jobs.id, job.id));
    return false;
  }
  const final = await forcedEnd(
    tx,
    core.search,
    job.id,
    job.deadlineReached ? 'E_DEADLINE' : 'E_LEASE_EXPIRED',
  );
  const writer = systemAppender(tx, core.events, job.id, job.attempt);
  await finaliseLocked(tx, writer.append, job.id, final);
  return writer.appended() > 0;
}

/** Takes over this host's running jobs of a previous boot without waiting for their leases (JOB-FR-05). */
export async function bootReclaim(core: JobsCore): Promise<number> {
  const published: string[] = [];
  const count = await withSystem(core.db, async (tx) => {
    const orphans = await tx
      .select({
        id: jobs.id,
        attempt: jobs.attempt,
        deadlineReached: sql<boolean>`${jobs.attemptDeadline} <= now()`,
      })
      .from(jobs)
      .where(
        and(
          eq(jobs.status, 'running'),
          sql`split_part(${jobs.leaseOwner}, ':', 1) = ${core.hostId}`,
          ne(jobs.leaseOwner, core.owner),
        ),
      )
      .for('update', { skipLocked: true });
    for (const job of orphans) {
      if (await recover(core, tx, job)) published.push(job.id);
    }
    return orphans.length;
  });
  for (const id of published) core.bus.publish(id);
  if (count > 0) core.wake();
  return count;
}

export interface Sweeper {
  tick(): Promise<void>;
  start(): void;
  stop(): Promise<void>;
}

export function createSweeper(core: JobsCore, active: Map<string, RunningAttempt>): Sweeper {
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> | null = null;
  let stopped = false;
  let lastPurge = 0;

  async function once() {
    const published: string[] = [];
    await withSystem(core.db, async (tx) => {
      // 1. Expired leases.
      const expired = await tx
        .select({
          id: jobs.id,
          attempt: jobs.attempt,
          deadlineReached: sql<boolean>`${jobs.attemptDeadline} <= now()`,
        })
        .from(jobs)
        .where(and(eq(jobs.status, 'running'), lte(jobs.leaseExpiresAt, sql`now()`)))
        .for('update', { skipLocked: true });
      for (const job of expired) {
        if (await recover(core, tx, job)) published.push(job.id);
      }
      // 3. Dispatched but never claimed: clear the mark so the dispatcher re-sends.
      await tx
        .update(jobs)
        .set({ dispatchedAt: null })
        .where(
          and(
            eq(jobs.status, 'queued'),
            lte(
              jobs.dispatchedAt,
              sql`now() - make_interval(secs => ${core.timings.redispatchAfterSec})`,
            ),
          ),
        );
    });
    for (const id of published) core.bus.publish(id);
    // 2. On this host, stop attempts past their deadline; their writes are already refused.
    for (const attempt of active.values()) {
      if (attempt.attemptDeadline.getTime() <= Date.now()) attempt.stop('deadline');
    }
    // 4. Wake the dispatcher for anything requeued.
    core.wake();
    // Prompt records expire after PROMPT_RETENTION_DAYS; the purge runs daily (JOB-NFR-11).
    if (Date.now() - lastPurge >= DAY_MS) {
      lastPurge = Date.now();
      await core.prompts.purge(core.db);
    }
  }

  const sweeper: Sweeper = {
    async tick() {
      if (running) return running;
      running = once()
        .catch((error: unknown) => {
          core
            .log()
            .warn(
              { error: error instanceof Error ? error.message : 'unknown' },
              'job sweep failed; retrying on the next loop',
            );
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    start() {
      const loop = () => {
        if (stopped) return;
        void sweeper.tick().finally(() => {
          if (!stopped) timer = setTimeout(loop, core.timings.sweepIntervalMs).unref();
        });
      };
      timer = setTimeout(loop, core.timings.sweepIntervalMs).unref();
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (running) await running;
    },
  };
  return sweeper;
}
