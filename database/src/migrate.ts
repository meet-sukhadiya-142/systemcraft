import { fileURLToPath } from 'node:url';
import { createPool } from './client.js';
import { migrationStatus, runMigrations, type MigrationStatus } from './migrator.js';

/** The committed migrations (`database/migrations/`), when running from source. The server bundle passes its copy. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations/', import.meta.url));

export type MigrateOptions = { databaseUrl: string; migrationsFolder?: string };

/**
 * Applies every pending committed migration under the advisory lock (PLT-04). Idempotent: a second run applies nothing.
 * Refuses with `migrations drifted` when an applied migration's committed file has changed or gone.
 */
export async function migrate(options: MigrateOptions): Promise<{ applied: number }> {
  const pool = createPool(options.databaseUrl, { max: 1 });
  try {
    const client = await pool.connect();
    try {
      return await runMigrations(client, {
        migrationsFolder: options.migrationsFolder ?? MIGRATIONS_FOLDER,
      });
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

/** Read-only pending and drift counts, as `/readyz` and `pnpm doctor` report them. */
export async function pendingMigrations(options: MigrateOptions): Promise<MigrationStatus> {
  const pool = createPool(options.databaseUrl, { max: 1 });
  try {
    return await migrationStatus(pool, {
      migrationsFolder: options.migrationsFolder ?? MIGRATIONS_FOLDER,
    });
  } finally {
    await pool.end();
  }
}
