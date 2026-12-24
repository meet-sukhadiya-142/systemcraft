import { type Database, schema, type Tx, withTenant } from '@systemcraft/db';
import type { JobResult, SearchResult, TerminalJobStatus } from '@systemcraft/domain';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { SearchService } from '#modules/scenarios/index.js';
import type { EventBus } from './events/bus.js';
import type { Events } from './events.js';

const { budgetLedger, jobs, proposals } = schema;

// Module 08 §2.3, finding 22: every runner write, lease renewal and new unit of work runs inside
// withOwnership, which re-checks status, attempt, owner, lease and deadline in the same transaction. Requeue
// and finalisation clear lease_owner in the same UPDATE (revocation), so a stale runner's next write fails
// at once. The bus is published only after the owning transaction commits.

/** One attempt of one job, as the runner that claimed it knows it. */
export interface AttemptRef {
  jobId: string;
  projectId: string;
  workspaceId: string;
  attempt: number;
  owner: string;
}

/** `E_STALE_ATTEMPT`: the attempt no longer owns its job, so it must write and publish nothing more. */
export class StaleAttempt extends Error {
  readonly code = 'E_STALE_ATTEMPT';
  constructor(readonly jobId: string) {
    super(`The attempt no longer owns job ${jobId}.`);
    this.name = 'StaleAttempt';
  }
}

export interface Owned {
  tx: Tx;
  /** The user asked to cancel: the runner stops at this step boundary. */
  cancelRequested: boolean;
  /** Appends a validated event with the next `seq`; published after commit. */
  append(type: string, data: unknown): Promise<number | null>;
  /** Appends events of one type together. */
  appendAll(type: string, data: readonly unknown[]): Promise<void>;
}

export interface OwnershipDeps {
  db: Database;
  events: Events;
  bus: EventBus;
}

export async function withOwnership<T>(
  deps: OwnershipDeps,
  a: AttemptRef,
  fn: (owned: Owned) => Promise<T>,
): Promise<T> {
  let appended = 0;
  const value = await withTenant(deps.db, a.workspaceId, async (tx) => {
    const [row] = await tx
      .select({ cancelRequestedAt: jobs.cancelRequestedAt })
      .from(jobs)
      .where(
        and(
          eq(jobs.id, a.jobId),
          eq(jobs.status, 'running'),
          eq(jobs.attempt, a.attempt),
          eq(jobs.leaseOwner, a.owner),
          gt(jobs.leaseExpiresAt, sql`now()`),
          gt(jobs.attemptDeadline, sql`now()`),
        ),
      )
      .for('update');
    if (!row) throw new StaleAttempt(a.jobId);
    return fn({
      tx,
      cancelRequested: row.cancelRequestedAt !== null,
      append: async (type, data) => {
        const seq = await deps.events.append(tx, a.jobId, a.attempt, type, data);
        if (seq !== null) appended += 1;
        return seq;
      },
      appendAll: async (type, data) => {
        appended += await deps.events.appendAll(tx, a.jobId, a.attempt, type, data);
      },
    });
  });
  if (appended > 0) deps.bus.publish(a.jobId);
  return value;
}

/** What `finalise()` writes: the terminal status, the result reference and the error. */
export interface Final {
  status: TerminalJobStatus;
  result: JobResult | null;
  search?: SearchResult;
  error: { code: string; message: string } | null;
}

export type Append = (type: string, data: unknown) => Promise<number | null>;

/**
 * The single terminal write (module 08 §2.3 "Finalisation"). The caller holds the job row's lock: the runner
 * through its ownership predicate, the sweeper and cancel through `status IN ('queued','running')`, and
 * publishes after commit. Appends `result` (when there is one), an `error` event for a failure, and `done`;
 * sets the terminal columns and revokes the lease in the same UPDATE.
 */
export async function finaliseLocked(
  tx: Tx,
  append: Append,
  jobId: string,
  final: Final,
): Promise<void> {
  const add = (type: string, data: unknown) => append(type, data);
  if (final.result) {
    await add('result', {
      result: final.result,
      ...(final.search ? { search: final.search } : {}),
    });
  }
  if (final.error && final.status !== 'succeeded' && final.status !== 'cancelled') {
    await add('error', {
      code: final.error.code,
      message: final.error.message.slice(0, 500),
      retryable: false,
    });
  }
  await add('done', { status: final.status });
  await tx
    .update(jobs)
    .set({
      status: final.status,
      resultRef: final.result
        ? { result: final.result, ...(final.search ? { search: final.search } : {}) }
        : null,
      error: final.error,
      finishedAt: sql`now()`,
      leaseOwner: null,
      leaseExpiresAt: null,
    })
    .where(eq(jobs.id, jobId));
}

/** An appender for system-mode writers (sweeper, boot reclaim, cancel), publishing after commit. */
export function systemAppender(tx: Tx, events: Events, jobId: string, attempt: number) {
  let appended = 0;
  const append: Append = async (type, data) => {
    const seq = await events.append(tx, jobId, attempt, type, data);
    if (seq !== null) appended += 1;
    return seq;
  };
  return { append, appended: () => appended };
}

/**
 * A forced end (`E_LEASE_EXPIRED`, `E_DEADLINE`) never discards verified work: a stored `checked` proposal
 * stays applicable (the job's read model carries it), and a search keeps its frontier as an `INCOMPLETE` result
 * that can be continued, so the job ends `degraded`; anything else ends `failed`.
 */
export async function forcedEnd(
  tx: Tx,
  search: SearchService,
  jobId: string,
  code: 'E_LEASE_EXPIRED' | 'E_DEADLINE',
): Promise<Final> {
  const [proposal] = await tx
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.jobId, jobId), eq(proposals.state, 'checked')));
  const error = {
    code,
    message:
      code === 'E_DEADLINE'
        ? 'The job ran out of time.'
        : 'The job stopped responding and could not be recovered.',
  };
  const [job] = await tx
    .select({ id: jobs.id, projectId: jobs.projectId, checkpoint: jobs.checkpoint })
    .from(jobs)
    .where(eq(jobs.id, jobId));
  const found = job ? await search.salvage(tx, job, error.message) : null;
  if (found)
    return {
      status: 'degraded',
      result: { type: 'search', id: found.coverageId },
      search: found,
      error,
    };
  return { status: proposal ? 'degraded' : 'failed', result: null, error };
}

/** A dead attempt's open reservations keep counting at their full amount until settled by ID. */
export async function reservationsUnknown(tx: Tx, jobId: string, attempt: number): Promise<void> {
  await tx
    .update(budgetLedger)
    .set({ status: 'unknown' })
    .where(
      and(
        eq(budgetLedger.jobId, jobId),
        eq(budgetLedger.attempt, attempt),
        eq(budgetLedger.status, 'reserved'),
      ),
    );
}
