import { createHash } from 'node:crypto';
import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator';
import type pg from 'pg';

// Applies the committed drizzle-kit migrations (E4-D1-04). The bookkeeping table matches drizzle's own
// (`drizzle.__drizzle_migrations`: hash, created_at = the journal's folderMillis), and a session advisory lock keyed
// by the target schema makes concurrent migrators queue instead of racing. Migrations never run at server start.

export const DEFAULT_SCHEMA = 'public';
export const DEFAULT_MIGRATIONS_SCHEMA = 'drizzle';
const MIGRATIONS_TABLE = '__drizzle_migrations';
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export type MigratorOptions = {
  migrationsFolder: string;
  /** Where the tables go; anything other than public is rewritten from drizzle-kit's `"public".` references. */
  schema?: string;
  /** Where the bookkeeping table goes; defaults to `drizzle` for public and to the target schema otherwise. */
  migrationsSchema?: string;
};

/** A pool or a single client: both can run one statement. */
export type Queryable = {
  query<R extends pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
};

type Resolved = { schema: string; migrationsSchema: string; migrations: MigrationMeta[] };

function quoteIdent(name: string): string {
  if (!SCHEMA_NAME.test(name)) {
    throw new Error(`Unsupported schema name '${name}'`);
  }
  return `"${name}"`;
}

function resolve(options: MigratorOptions): Resolved {
  const schema = options.schema ?? DEFAULT_SCHEMA;
  const migrationsSchema =
    options.migrationsSchema ?? (schema === DEFAULT_SCHEMA ? DEFAULT_MIGRATIONS_SCHEMA : schema);
  quoteIdent(schema);
  quoteIdent(migrationsSchema);
  return {
    schema,
    migrationsSchema,
    migrations: readMigrationFiles({ migrationsFolder: options.migrationsFolder }),
  };
}

/** A signed 64-bit advisory-lock key derived from the target schema. */
export function migrationLockKey(schema: string): string {
  return createHash('sha256')
    .update(`systemcraft:migrations:${schema}`)
    .digest()
    .readBigInt64BE(0)
    .toString();
}

function statementsFor(migration: MigrationMeta, schema: string): string[] {
  return migration.sql
    .map((statement) =>
      schema === DEFAULT_SCHEMA
        ? statement
        : statement.replaceAll('"public".', `${quoteIdent(schema)}.`),
    )
    .filter((statement) => statement.trim() !== '');
}

async function lastAppliedMillis(
  client: Queryable,
  migrationsSchema: string,
): Promise<number | null> {
  const table = `${quoteIdent(migrationsSchema)}.${quoteIdent(MIGRATIONS_TABLE)}`;
  const exists = await client.query<{ present: boolean }>(
    'SELECT to_regclass($1) IS NOT NULL AS present',
    [`${migrationsSchema}.${MIGRATIONS_TABLE}`],
  );
  if (exists.rows[0]?.present !== true) {
    return null;
  }
  const last = await client.query<{ created_at: string | null }>(
    `SELECT created_at FROM ${table} ORDER BY created_at DESC LIMIT 1`,
  );
  const value = last.rows[0]?.created_at;
  return value === undefined || value === null ? null : Number(value);
}

function pendingOf(migrations: MigrationMeta[], last: number | null): MigrationMeta[] {
  return migrations.filter((migration) => last === null || migration.folderMillis > last);
}

export type MigrationStatus = { total: number; pending: number };

/** Read-only: how many committed migrations the database has not applied yet (`/readyz`). */
export async function migrationStatus(
  client: Queryable,
  options: MigratorOptions,
): Promise<MigrationStatus> {
  const { migrationsSchema, migrations } = resolve(options);
  const last = await lastAppliedMillis(client, migrationsSchema);
  return { total: migrations.length, pending: pendingOf(migrations, last).length };
}

/** Applies every pending migration in one transaction under the schema's advisory lock. */
export async function runMigrations(
  client: pg.ClientBase,
  options: MigratorOptions,
): Promise<{ applied: number }> {
  const { schema, migrationsSchema, migrations } = resolve(options);
  const lockKey = migrationLockKey(schema);
  await client.query('SELECT pg_advisory_lock($1::bigint)', [lockKey]);
  try {
    const pending = pendingOf(migrations, await lastAppliedMillis(client, migrationsSchema));
    if (pending.length === 0) {
      return { applied: 0 };
    }
    const table = `${quoteIdent(migrationsSchema)}.${quoteIdent(MIGRATIONS_TABLE)}`;
    await client.query('BEGIN');
    try {
      // drizzle-kit leaves CREATE TABLE and CREATE INDEX unqualified; they resolve to the target schema.
      await client.query(`SET LOCAL search_path TO ${quoteIdent(schema)}`);
      await client.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(migrationsSchema)}`);
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${table} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`,
      );
      for (const migration of pending) {
        for (const statement of statementsFor(migration, schema)) {
          await client.query(statement);
        }
        await client.query(`INSERT INTO ${table} (hash, created_at) VALUES ($1, $2)`, [
          migration.hash,
          migration.folderMillis,
        ]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    return { applied: pending.length };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]);
  }
}
