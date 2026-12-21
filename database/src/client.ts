import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export type Db = NodePgDatabase<typeof schema> & { $client: pg.Pool };
/** A transaction handle from `db.transaction()`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type PoolOptions = {
  /** Unquoted schema name for `search_path`; the test helper's per-file schema. */
  searchPath?: string;
  max?: number;
};

export function createPool(databaseUrl: string, options: PoolOptions = {}): pg.Pool {
  return new pg.Pool({
    connectionString: databaseUrl,
    max: options.max ?? 10,
    ...(options.searchPath === undefined
      ? {}
      : { options: `-c search_path=${options.searchPath}` }),
  });
}

export function createDb(pool: pg.Pool): Db {
  return drizzle({ client: pool, schema });
}
