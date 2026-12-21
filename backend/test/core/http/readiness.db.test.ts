import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb, createPool, MIGRATIONS_FOLDER, runMigrations } from '@systemcraft/db';
import {
  DATABASE_URL,
  describeDb,
  testSchemaName,
  withClient,
  withTestDb,
} from '@systemcraft/db/testing';
import { ReadyResponse } from '@systemcraft/domain';
import { createLifecycle } from '../../../src/core/lifecycle/shutdown.js';
import { buildTestApp } from '../../support/app.js';

// PLT-04 and PLT-05: /readyz on a real PostgreSQL names `migrations pending` on an unmigrated database and
// `migrations drifted` after an applied migration was edited; PLT-11: `shutting down` from the first signal; on crest,
// `ledgerOpening` until the T1 opening row exists.

describeDb('readiness against PostgreSQL', () => {
  const schemas: string[] = [];

  afterAll(async () => {
    await withClient(async (client) => {
      for (const schema of schemas) {
        await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      }
    });
  });

  async function freshSchema(): Promise<{ schema: string; pool: pg.Pool }> {
    const schema = testSchemaName('ready');
    schemas.push(schema);
    await withClient((client) => client.query(`CREATE SCHEMA "${schema}"`));
    return { schema, pool: createPool(DATABASE_URL, { searchPath: schema, max: 2 }) };
  }

  async function ready(app: Awaited<ReturnType<typeof buildTestApp>>['app']) {
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    return { status: response.statusCode, body: ReadyResponse.parse(response.json()) };
  }

  it('reports migrations pending (503) until the schema is migrated, then ready (200)', async () => {
    const { schema, pool } = await freshSchema();
    const migrations = { migrationsFolder: MIGRATIONS_FOLDER, schema };
    const { app } = await buildTestApp({ db: createDb(pool), migrations });
    try {
      const before = await ready(app);
      expect(before.status).toBe(503);
      expect(before.body).toMatchObject({
        status: 'not_ready',
        checks: { db: 'ok', migrations: 'migrations pending' },
      });

      await withClient((client) => runMigrations(client, migrations));

      expect(await ready(app)).toEqual({
        status: 200,
        body: {
          status: 'ready',
          checks: {
            db: 'ok',
            migrations: 'ok',
            bundles: 'ok',
            jobRunner: 'ok',
            ledgerOpening: 'ok',
          },
        },
      });
    } finally {
      await app.close();
      await pool.end();
    }
  });

  it('reports migrations drifted (503) after an applied migration was edited', async () => {
    const { schema, pool } = await freshSchema();
    const migrations = { migrationsFolder: MIGRATIONS_FOLDER, schema };
    await withClient((client) => runMigrations(client, migrations));
    await withClient((client) =>
      client.query(`UPDATE "${schema}".__drizzle_migrations SET hash = 'edited'`),
    );
    const { app } = await buildTestApp({ db: createDb(pool), migrations });
    try {
      const response = await ready(app);
      expect(response.status).toBe(503);
      expect(response.body.checks.migrations).toBe('migrations drifted');
    } finally {
      await app.close();
      await pool.end();
    }
  });

  describe('on a migrated database', () => {
    const testDb = withTestDb();

    it('PLT-11: answers 503 `shutting down` from the first signal on', async () => {
      const { db, migrations } = testDb();
      const lifecycle = createLifecycle();
      const { app } = await buildTestApp({ db, migrations, lifecycle });
      try {
        expect((await ready(app)).status).toBe(200);
        lifecycle.markStopping();
        const stopping = await ready(app);
        expect(stopping.status).toBe(503);
        expect(stopping.body).toMatchObject({
          status: 'not_ready',
          checks: { shutdown: 'shutting down', db: 'ok', migrations: 'ok' },
        });
      } finally {
        await app.close();
      }
    });

    it('on crest, stays 503 on ledgerOpening until the T1 opening row exists', async () => {
      const { db, migrations, pool } = testDb();
      const { app } = await buildTestApp({ db, migrations, config: { appEnv: 'crest' } });
      try {
        expect((await ready(app)).body.checks.ledgerOpening).toBe(
          'T1 opening balance not recorded',
        );
        await pool.query(
          `INSERT INTO budget_ledger (id, model, reserved_micro_usd, cost_micro_usd, status, tag, key_class, evidence_ref)
           VALUES ('led_aaaaaaaaaaaaaaaa', 'probe', 1000000, 1000000, 'settled', 'opening', 'probe', 'probe-report')`,
        );
        expect(await ready(app)).toMatchObject({ status: 200, body: { status: 'ready' } });
      } finally {
        await app.close();
      }
    });
  });
});
