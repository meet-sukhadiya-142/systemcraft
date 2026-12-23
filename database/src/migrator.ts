import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { roleOption } from './client.js';

// PLT-04: Drizzle's migrator, wrapped with an advisory lock (two migrators never race) and a drift check
// (an applied migration whose committed file changed or disappeared is never re-applied: refuse instead).

export const MIGRATIONS_SCHEMA = 'drizzle';
export const MIGRATIONS_TABLE = '__drizzle_migrations';
const LOCK_KEY = 'systemcraft:migrate';

interface Queryable {
  query<R extends pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
}

interface MigrationFile {
  tag: string;
  when: number;
  hash: string;
}

export type MigrationStatus =
  | { state: 'ok'; applied: number }
  | { state: 'pending'; applied: number; pending: string[] }
  | { state: 'drifted'; applied: number; drifted: string[] };

/** The committed migrations, hashed exactly as Drizzle hashes them (SHA-256 of the file, hex). */
export function readMigrations(folder: string): MigrationFile[] {
  const journal = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  return journal.entries.map(({ tag, when }) => ({
    tag,
    when,
    hash: createHash('sha256')
      .update(readFileSync(join(folder, `${tag}.sql`), 'utf8'))
      .digest('hex'),
  }));
}

/** Compares the database's applied migrations with the committed files. Read-only. */
export async function migrationStatus(db: Queryable, folder: string): Promise<MigrationStatus> {
  let files: MigrationFile[];
  try {
    files = readMigrations(folder);
  } catch {
    return { state: 'drifted', applied: 0, drifted: ['meta/_journal.json'] };
  }
  const { rows: exists } = await db.query<{ table: string | null }>(
    `SELECT to_regclass('${MIGRATIONS_SCHEMA}.${MIGRATIONS_TABLE}') AS table`,
  );
  const applied = exists[0]?.table
    ? (
        await db.query<{ hash: string; created_at: string }>(
          `SELECT hash, created_at FROM ${MIGRATIONS_SCHEMA}.${MIGRATIONS_TABLE} ORDER BY created_at`,
        )
      ).rows
    : [];

  const byWhen = new Map(files.map((file) => [file.when, file]));
  const drifted = applied
    .filter((row) => byWhen.get(Number(row.created_at))?.hash !== row.hash)
    .map((row) => byWhen.get(Number(row.created_at))?.tag ?? `applied at ${row.created_at}`);
  // Drizzle applies only files newer than the last applied one, so an older unapplied file is drift too.
  const last = applied.length ? Number(applied[applied.length - 1]!.created_at) : -Infinity;
  const appliedWhen = new Set(applied.map((row) => Number(row.created_at)));
  drifted.push(
    ...files.filter((file) => file.when <= last && !appliedWhen.has(file.when)).map((f) => f.tag),
  );
  if (drifted.length) return { state: 'drifted', applied: applied.length, drifted };

  const pending = files.filter((file) => file.when > last).map((file) => file.tag);
  if (pending.length) return { state: 'pending', applied: applied.length, pending };
  return { state: 'ok', applied: applied.length };
}

export class MigrationDriftError extends Error {
  constructor(readonly drifted: string[]) {
    super(`migrations drifted: ${drifted.join(', ')}`);
    this.name = 'MigrationDriftError';
  }
}

/**
 * Applies pending migrations under a session advisory lock. Returns the tags it applied. `role` runs them as
 * that role, so it owns what they create (tests mirror the VM, where the app role owns its tables).
 */
export async function runMigrations(
  url: string,
  folder: string,
  options: { role?: string } = {},
): Promise<string[]> {
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 10_000,
    options: roleOption(options.role),
  });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);
    const status = await migrationStatus(client, folder);
    if (status.state === 'drifted') throw new MigrationDriftError(status.drifted);
    if (status.state === 'ok') return [];
    await migrate(drizzle(client), {
      migrationsFolder: folder,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
    return status.pending;
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY]).catch(() => {});
    await client.end().catch(() => undefined);
  }
}
