import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';
import { createDb, createPool, type Db } from '../../src/client.js';
import { MIGRATIONS_FOLDER } from '../../src/migrate.js';
import { runMigrations, type MigratorOptions } from '../../src/migrator.js';

// Database-backed tests run against a real PostgreSQL 16 (DATABASE_URL), each file in its own throwaway schema, so they
// never touch the tables in `public`. From the repository root, `pnpm test` provides DATABASE_URL (the embedded
// PostgreSQL when it is set up, PLT-13). Without one they are skipped visibly, except in CI, where that fails the run.

export const DATABASE_URL = process.env.DATABASE_URL ?? '';
const IN_CI = process.env.CI === 'true' || process.env.CI === '1';

if (IN_CI && DATABASE_URL === '') {
  throw new Error('DATABASE_URL is not set: database-backed tests must run in CI, not skip');
}

/** `describe`, skipped (and labelled) when no database is configured outside CI. */
export function describeDb(name: string, body: () => void): void {
  describe.skipIf(DATABASE_URL === '')(`${name} (requires PostgreSQL)`, body);
}

export type TestDb = {
  db: Db;
  pool: pg.Pool;
  schema: string;
  migrations: MigratorOptions;
};

export type TestDbOptions = {
  /** Apply the committed migrations (default). Off for the migrator and `/readyz` tests. */
  migrate?: boolean;
};

/** A fresh, uniquely named schema name (`test_<hex>`); valid for the migrator's schema rule. */
export function testSchemaName(prefix = 'test'): string {
  return `${prefix}_${randomBytes(6).toString('hex')}`;
}

/** Runs `body` with a single client from a short-lived pool on DATABASE_URL. */
export async function withClient<T>(body: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  try {
    const client = await pool.connect();
    try {
      return await body(client);
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function createTestDb(options: TestDbOptions): Promise<TestDb & { drop(): Promise<void> }> {
  const schema = testSchemaName();
  const admin = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  const migrations = { migrationsFolder: MIGRATIONS_FOLDER, schema };
  await admin.query(`CREATE SCHEMA "${schema}"`);
  if (options.migrate !== false) {
    const client = await admin.connect();
    try {
      await runMigrations(client, migrations);
    } finally {
      client.release();
    }
  }
  const pool = createPool(DATABASE_URL, { searchPath: schema, max: 4 });
  return {
    db: createDb(pool),
    pool,
    schema,
    migrations,
    async drop() {
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    },
  };
}

/**
 * A fresh schema for the enclosing suite (PLT-04 `withTestDb()`), migrated unless `migrate: false`, and
 * dropped afterwards. Returns a getter because the schema exists only once `beforeAll` has run.
 */
export function withTestDb(options: TestDbOptions = {}): () => TestDb {
  let current: (TestDb & { drop(): Promise<void> }) | undefined;
  beforeAll(async () => {
    current = await createTestDb(options);
  });
  afterAll(async () => {
    await current?.drop();
  });
  return () => {
    if (current === undefined) {
      throw new Error('The test database is not ready');
    }
    return current;
  };
}
