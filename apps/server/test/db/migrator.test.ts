import pg from 'pg';
import { afterAll, expect, it } from 'vitest';
import { PATHS } from '../../src/config/paths.js';
import { createDb, createPool } from '../../src/db/client.js';
import { migrationStatus, runMigrations, type MigratorOptions } from '../../src/db/migrator.js';
import { buildTestApp } from '../support/app.js';
import { DATABASE_URL, describeDb, testSchemaName, withClient } from '../support/db.js';

// E4-D1-04 acceptance: migrations create every table, a second run is a no-op, concurrent migrators do not race, and
// /readyz reports `migrations pending` (503) on an unmigrated database.

const TABLE_COUNT = 20;

describeDb('migrator', () => {
  const schemas: string[] = [];

  function freshSchema(): MigratorOptions & { schema: string } {
    const schema = testSchemaName('mig');
    schemas.push(schema);
    return { migrationsFolder: PATHS.migrations, schema };
  }

  afterAll(async () => {
    await withClient(async (client) => {
      for (const schema of schemas) {
        await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      }
    });
  });

  it('creates every table on the first run, and a second run is a no-op', async () => {
    const options = freshSchema();
    await withClient(async (client) => {
      expect(await migrationStatus(client, options)).toEqual({ total: 1, pending: 1 });
      expect(await runMigrations(client, options)).toEqual({ applied: 1 });
      expect(await runMigrations(client, options)).toEqual({ applied: 0 });
      expect(await migrationStatus(client, options)).toEqual({ total: 1, pending: 0 });
      const tables = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM pg_tables WHERE schemaname = $1 AND tablename <> '__drizzle_migrations'`,
        [options.schema],
      );
      expect(tables.rows[0]?.count).toBe(TABLE_COUNT);
    });
  });

  it('queues concurrent migrators on the advisory lock, so exactly one applies', async () => {
    const options = freshSchema();
    const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 3 });
    try {
      const results = await Promise.all(
        [0, 1, 2].map(async () => {
          const client = await pool.connect();
          try {
            return await runMigrations(client, options);
          } finally {
            client.release();
          }
        }),
      );
      expect(results.map((result) => result.applied).sort()).toEqual([0, 0, 1]);
    } finally {
      await pool.end();
    }
  });

  it('makes /readyz report migrations pending until the schema is migrated', async () => {
    const options = freshSchema();
    await withClient((client) => client.query(`CREATE SCHEMA "${options.schema}"`));
    const pool = createPool(DATABASE_URL, { searchPath: options.schema, max: 2 });
    const { app } = await buildTestApp({ db: createDb(pool), migrations: options });
    try {
      const before = await app.inject({ method: 'GET', url: '/readyz' });
      expect(before.statusCode).toBe(503);
      expect(before.json()).toMatchObject({
        status: 'not_ready',
        checks: { db: 'ok', migrations: 'migrations pending' },
      });

      await withClient((client) => runMigrations(client, options));

      const after = await app.inject({ method: 'GET', url: '/readyz' });
      expect(after.statusCode).toBe(200);
      expect(after.json()).toEqual({
        status: 'ready',
        checks: { db: 'ok', migrations: 'ok', bundles: 'ok', jobRunner: 'ok', ledgerOpening: 'ok' },
      });
    } finally {
      await app.close();
      await pool.end();
    }
  });
});
