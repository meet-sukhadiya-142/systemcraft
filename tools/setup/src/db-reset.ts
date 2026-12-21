import { rm } from 'node:fs/promises';
import { relative } from 'node:path';
import { prepareDatabase } from './db-prepare.js';
import { embeddedConfig, isRunning, SetupError } from './embedded-db.js';
import { localEnv } from './env-file.js';
import { REPO_ROOT } from './paths.js';

// `pnpm db:reset` (PLT-13): deletes the embedded database folder (EMBEDDED_PG_DIR) and repeats setup step 5: create the
// cluster and the least-privilege role, migrate, load the samples. All local projects are lost. A database named by
// DATABASE_URL is never touched; reset that one with its own tools (REPO §7).

async function main(): Promise<void> {
  const env = localEnv();
  if ((env['DATABASE_URL'] ?? '') !== '') {
    throw new SetupError(
      'DATABASE_URL is set, so pnpm db:reset leaves that database alone',
      'For the Docker database: docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml down -v, then pnpm db:up and pnpm db:migrate',
    );
  }
  const config = embeddedConfig(env);
  if (await isRunning(config)) {
    throw new SetupError(
      'The embedded PostgreSQL is running (is pnpm dev still open?)',
      'Stop pnpm dev with Ctrl+C, then run pnpm db:reset again',
    );
  }
  console.log(`Deleting ${relative(REPO_ROOT, config.dataDir)} and recreating the local database`);
  await rm(config.dataDir, { recursive: true, force: true });
  await rm(config.logFile, { force: true });
  await rm(`${config.dataDir}.pg_ctl.log`, { force: true });
  await prepareDatabase(env);
  console.log('✓ Local database reset: migrated, samples loaded');
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(
      error instanceof SetupError
        ? `✗ ${error.message}\n  Fix: ${error.fix}`
        : `✗ ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  },
);
