import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, type DbHandle, runMigrations } from '@systemcraft/db';
import { type TestDb, testDatabaseUrl, withTestDb } from '@systemcraft/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paths } from '../config/paths.js';
import { testApp } from '../testing.js';

describe.skipIf(!testDatabaseUrl())('/readyz with a database', () => {
  let testDb: TestDb;
  let db: DbHandle;
  beforeAll(async () => {
    testDb = await withTestDb();
    db = createDb(testDb.url, { max: 2 });
  });
  afterAll(async () => {
    await db?.close();
    await testDb?.drop();
  });

  const readyz = async (migrationsFolder = paths.migrations) => {
    const { app } = await testApp({ db, migrationsFolder });
    const response = await app.inject('/readyz');
    await app.close();
    return { status: response.statusCode, body: response.json() };
  };

  it('is 503 with migrations pending, then 200 once migrated, and 503 when a file drifts', async () => {
    expect(await readyz()).toEqual({
      status: 503,
      body: { status: 'not ready', checks: { db: 'ok', migrations: 'pending', bundles: 'ok' } },
    });

    await runMigrations(testDb.url, paths.migrations);
    expect(await readyz()).toEqual({
      status: 200,
      body: { status: 'ready', checks: { db: 'ok', migrations: 'ok', bundles: 'ok' } },
    });

    const edited = mkdtempSync(join(tmpdir(), 'sc-migrations-'));
    cpSync(paths.migrations, edited, { recursive: true });
    const file = join(edited, '0000_init.sql');
    writeFileSync(file, `${readFileSync(file, 'utf8')}-- edited\n`);
    expect((await readyz(edited)).body.checks.migrations).toBe('drifted');
  });
});
