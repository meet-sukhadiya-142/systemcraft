import { migrate } from '@systemcraft/db';
import { PATHS } from './config/paths.js';
import { createLogger } from './log.js';

// The migrate command of the image: `node dist/core/migrate.js` (the Compose `migrate` service, cutover step 4). It runs
// the database package's migrator on DATABASE_URL under the advisory lock; a second run is a no-op, and an edited,
// applied migration stops it with `migrations drifted`. Only DATABASE_URL is read; its value is never printed.

const log = createLogger(process.env['LOG_LEVEL'] ?? 'info');

async function main(argv: readonly string[]): Promise<number> {
  if (argv.includes('--help')) {
    process.stdout.write(
      'Usage: node dist/core/migrate.js\nApplies pending migrations to DATABASE_URL under an advisory lock.\n',
    );
    return 0;
  }
  const databaseUrl = process.env['DATABASE_URL'];
  if (databaseUrl === undefined || databaseUrl === '') {
    log.error('DATABASE_URL is required');
    return 1;
  }
  const { applied } = await migrate({ databaseUrl, migrationsFolder: PATHS.migrations });
  log.info({ applied }, applied === 0 ? 'migrations up to date' : 'migrations applied');
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    log.error({ err: error }, 'migration failed');
    process.exitCode = 1;
  },
);
