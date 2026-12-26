import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationDriftError, migrationStatus, runMigrations } from '../src/migrator.js';
import { type TestDb, testDatabaseUrl, withTestDb } from '../src/testing.js';

const migrations = fileURLToPath(new URL('../migrations', import.meta.url));
const ALL = [
  '0000_init',
  '0001_accounts',
  '0002_tenancy',
  '0003_project_soft_delete',
  '0004_provider_keys',
  '0005_provider_key_unchecked',
  '0006_workspace_lifecycle',
];

async function status(url: string, folder = migrations) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await migrationStatus(client, folder);
  } finally {
    await client.end();
  }
}

describe.skipIf(!testDatabaseUrl())('migrator', () => {
  let testDb: TestDb;
  beforeAll(async () => {
    testDb = await withTestDb();
  });
  afterAll(async () => testDb?.drop());

  it('reports pending, applies once, then is a no-op', async () => {
    expect(await status(testDb.url)).toMatchObject({ state: 'pending', pending: ALL });
    expect(await runMigrations(testDb.url, migrations)).toEqual(ALL);
    expect(await status(testDb.url)).toEqual({ state: 'ok', applied: ALL.length });
    expect(await runMigrations(testDb.url, migrations)).toEqual([]);
  });

  it('refuses when an applied migration file changed', async () => {
    const edited = mkdtempSync(join(tmpdir(), 'sc-migrations-'));
    cpSync(migrations, edited, { recursive: true });
    const file = join(edited, '0000_init.sql');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n-- edited\n`);
    expect(await status(testDb.url, edited)).toMatchObject({
      state: 'drifted',
      drifted: ['0000_init'],
    });
    await expect(runMigrations(testDb.url, edited)).rejects.toBeInstanceOf(MigrationDriftError);
  });

  it('serialises concurrent migrators with the advisory lock', async () => {
    const fresh = await withTestDb();
    try {
      const results = await Promise.all([
        runMigrations(fresh.url, migrations),
        runMigrations(fresh.url, migrations),
      ]);
      expect(results.flat()).toEqual(ALL);
      expect(await status(fresh.url)).toEqual({ state: 'ok', applied: ALL.length });
    } finally {
      await fresh.drop();
    }
  });
});
