import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;
/** A pooled connection held for LISTEN (settings changes, job events). */
export type PoolClient = pg.PoolClient;

export interface DbHandle {
  db: Database;
  pool: pg.Pool;
  close: () => Promise<void>;
}

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * The startup option that runs a connection as `role` (tests: a non-superuser subject to row-level
 * security). Set at connect time, so a role that cannot be assumed fails the connection loudly.
 */
export function roleOption(role: string | undefined): string | undefined {
  if (role === undefined) return undefined;
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid role name: ${role}`);
  return `-c role=${role}`;
}

/** One connection pool per process. Connections open lazily, so a down database never blocks startup. */
export function createDb(url: string, options: { max?: number; role?: string } = {}): DbHandle {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30_000,
    options: roleOption(options.role),
  });
  // An idle client losing its connection must not crash the process; the next query reports it.
  pool.on('error', () => undefined);
  return { db: drizzle(pool, { schema }), pool, close: () => pool.end() };
}
