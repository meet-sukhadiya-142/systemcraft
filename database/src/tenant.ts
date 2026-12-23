import { sql } from 'drizzle-orm';
import type { Database } from './client.js';

// Module 06 IAM-06: the transaction helpers that row-level security reads (CONTRACTS §11.4). Every query on
// `projects` or a project-scoped table runs inside one of them; with no context the policies return no row.

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

/** Runs `fn` in a transaction scoped to one workspace: `app.workspace_id` is set for this transaction only. */
export function withTenant<T>(
  db: Database,
  workspaceId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.workspace_id', ${workspaceId}, true)`);
    return fn(tx);
  });
}

/**
 * Runs `fn` in system mode, which every policy admits. Reserved for the job dispatcher, the sweeper, boot
 * reclaim and the job claim (A§7.9); each job then runs under its own workspace. Never for a request.
 */
export function withSystem<T>(db: Database, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.system', 'on', true)`);
    return fn(tx);
  });
}
