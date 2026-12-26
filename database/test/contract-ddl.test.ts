import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrator.js';
import { type TestDb, testDatabaseUrl, withTestDb } from '../src/testing.js';

// CONTRACTS §10 check 13: the §9 DDL runs on an empty PostgreSQL 16 database, and the Drizzle
// migrations create the same tables and columns.

/** Raised by every migration that adds a table (0002: +workspaces, memberships, invitations, audit_events,
 * platform_settings, workspace_settings; −project_members; 0004: +provider_credentials). */
const TABLE_COUNT = 29;

const root = new URL('../../', import.meta.url);
const migrations = fileURLToPath(new URL('database/migrations', root));

function contractDdl(): string {
  const text = readFileSync(new URL('docs/implementation/CONTRACTS.md', root), 'utf8');
  const section = text.slice(text.search(/^## 9\. /m));
  const match = /```sql\n([\s\S]*?)```/.exec(section);
  if (!match) throw new Error('CONTRACTS §9 SQL block not found');
  return match[1]!;
}

async function columns(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ t: string; c: string; type: string; nullable: string }>(
      `SELECT table_name AS t, column_name AS c, udt_name AS type, is_nullable AS nullable
         FROM information_schema.columns WHERE table_schema = 'public'
        ORDER BY table_name, column_name`,
    );
    const fks = await client.query<{ name: string }>(
      `SELECT conname AS name FROM pg_constraint
        WHERE contype = 'f' AND connamespace = 'public'::regnamespace ORDER BY conname`,
    );
    return {
      columns: rows.map((r) => `${r.t}.${r.c} ${r.type} ${r.nullable}`),
      fkCount: fks.rowCount,
    };
  } finally {
    await client.end();
  }
}

describe.skipIf(!testDatabaseUrl())('contract check 13: §9 DDL matches the migrations', () => {
  let fromDdl: TestDb;
  let fromMigrations: TestDb;
  beforeAll(async () => {
    [fromDdl, fromMigrations] = await Promise.all([withTestDb(), withTestDb()]);
  });
  afterAll(async () => Promise.all([fromDdl?.drop(), fromMigrations?.drop()]));

  it('creates the same tables, columns and foreign keys', async () => {
    const client = new pg.Client({ connectionString: fromDdl.url });
    await client.connect();
    await client.query(contractDdl()).finally(() => client.end());
    await runMigrations(fromMigrations.url, migrations);

    const [ddl, drizzle] = await Promise.all([columns(fromDdl.url), columns(fromMigrations.url)]);
    expect(new Set(ddl.columns.map((c) => c.split('.')[0])).size).toBe(TABLE_COUNT);
    expect(drizzle.columns).toEqual(ddl.columns);
    expect(drizzle.fkCount).toBe(ddl.fkCount);
  });
});
