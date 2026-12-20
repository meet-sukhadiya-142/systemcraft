import { createPool } from './client.js';
import { runMigrations } from './migrator.js';
import { PATHS } from '../config/paths.js';
import { createLogger } from '../logger.js';

// CLI: `node dist/db/migrate.js` (image, Compose `migrate` service) or `pnpm db:migrate` (laptop, reads the root .env).
// A second run is a no-op. Only DATABASE_URL is read; the value is never printed.

const log = createLogger(process.env['LOG_LEVEL'] ?? 'info');

async function main(): Promise<number> {
  if (process.argv.includes('--help')) {
    log.info('Usage: migrate — applies pending migrations to DATABASE_URL under an advisory lock');
    return 0;
  }
  const databaseUrl = process.env['DATABASE_URL'];
  if (databaseUrl === undefined || databaseUrl === '') {
    log.error('DATABASE_URL is required');
    return 1;
  }
  const pool = createPool(databaseUrl, { max: 1 });
  const client = await pool.connect();
  try {
    const { applied } = await runMigrations(client, { migrationsFolder: PATHS.migrations });
    log.info({ applied }, applied === 0 ? 'migrations up to date' : 'migrations applied');
    return 0;
  } finally {
    client.release();
    await pool.end();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    log.error({ err: error }, 'migration failed');
    process.exitCode = 1;
  },
);
