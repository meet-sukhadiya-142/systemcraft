import { schema, type Tx } from '@systemcraft/db';
import type { CheckpointStore, WorkAllowance } from '@systemcraft/domain';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Own } from './types.js';

const { jobs } = schema;

// Module 08 §2.3 "Checkpoints and allowance": a checkpoint merges into jobs.checkpoint inside the owning
// transaction, so a new attempt skips completed steps; the work allowance is charged at dispatch, in the
// same transaction as the ledger reservation, and restored only when that reservation is released unsent.

export const allowanceSchema = z.strictObject({
  llmCalls: z.number().int().min(0),
  repairs: z.number().int().min(0),
  searchEvaluations: z.number().int().min(0),
});

export const checkpointSchema = z.record(z.string(), z.unknown());

export type AllowanceUnit = keyof WorkAllowance;

/** Takes one unit; false when none is left. */
export async function takeAllowance(tx: Tx, jobId: string, unit: AllowanceUnit): Promise<boolean> {
  const left = sql`COALESCE((${jobs.remaining} ->> ${unit})::int, 0)`;
  const rows = await tx
    .update(jobs)
    .set({
      remaining: sql`jsonb_set(${jobs.remaining}, ARRAY[${unit}]::text[], to_jsonb(${left} - 1))`,
    })
    .where(and(eq(jobs.id, jobId), sql`${left} > 0`))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

export async function restoreAllowance(tx: Tx, jobId: string, unit: AllowanceUnit): Promise<void> {
  const left = sql`COALESCE((${jobs.remaining} ->> ${unit})::int, 0)`;
  await tx
    .update(jobs)
    .set({
      remaining: sql`jsonb_set(${jobs.remaining}, ARRAY[${unit}]::text[], to_jsonb(${left} + 1))`,
    })
    .where(eq(jobs.id, jobId));
}

export async function searchEvaluationsLeft(tx: Tx, jobId: string): Promise<number> {
  const [row] = await tx.select({ remaining: jobs.remaining }).from(jobs).where(eq(jobs.id, jobId));
  return row ? allowanceSchema.parse(row.remaining).searchEvaluations : 0;
}

/** Charges `count` search evaluations with a persisted search checkpoint; false when they do not fit. */
export async function takeSearchEvaluations(
  tx: Tx,
  jobId: string,
  count: number,
): Promise<boolean> {
  const left = sql`COALESCE((${jobs.remaining} ->> 'searchEvaluations')::int, 0)`;
  const rows = await tx
    .update(jobs)
    .set({
      remaining: sql`jsonb_set(${jobs.remaining}, ARRAY['searchEvaluations']::text[], to_jsonb(${left} - ${count}))`,
    })
    .where(and(eq(jobs.id, jobId), sql`${left} >= ${count}`))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

/** Merges one step into the job's checkpoint inside the caller's owning transaction. */
export async function saveCheckpoint(
  tx: Tx,
  jobId: string,
  stepId: string,
  data: unknown,
): Promise<void> {
  await tx
    .update(jobs)
    .set({
      checkpoint: sql`${jobs.checkpoint} || jsonb_build_object(${stepId}::text, ${JSON.stringify(data ?? null)}::jsonb)`,
    })
    .where(eq(jobs.id, jobId));
}

export function createCheckpointStore(own: Own, jobId: string): CheckpointStore {
  return {
    load: () =>
      own(async ({ tx }) => {
        const [row] = await tx
          .select({ checkpoint: jobs.checkpoint })
          .from(jobs)
          .where(eq(jobs.id, jobId));
        return checkpointSchema.parse(row?.checkpoint ?? {});
      }),
    save: (stepId, data) => own(({ tx }) => saveCheckpoint(tx, jobId, stepId, data)),
  };
}
