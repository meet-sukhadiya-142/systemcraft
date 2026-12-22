import { createDb, MigrationDriftError, migrationStatus, runMigrations } from '@systemcraft/db';
import { paths } from './config/paths.js';

// The migrate command (Platform §2.5): an explicit step, never run by the server on start.
//   node dist/core/migrate.js            apply pending migrations under an advisory lock
//   node dist/core/migrate.js --status   report ok (exit 0), pending (exit 2) or drifted (exit 1)
const out = (line: string) => process.stdout.write(`${line}\n`);
const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('[migrate] DATABASE_URL is not set\n');
  process.exit(1);
}

try {
  if (process.argv.includes('--status')) {
    const handle = createDb(url, { max: 1 });
    const status = await migrationStatus(handle.pool, paths.migrations).finally(handle.close);
    if (status.state === 'ok') out(`migrations ok (${status.applied} applied)`);
    if (status.state === 'pending') out(`migrations pending: ${status.pending.join(', ')}`);
    if (status.state === 'drifted') out(`migrations drifted: ${status.drifted.join(', ')}`);
    process.exit({ ok: 0, pending: 2, drifted: 1 }[status.state]);
  }
  const applied = await runMigrations(url, paths.migrations);
  out(
    applied.length
      ? `migrations applied: ${applied.join(', ')}`
      : 'migrations ok (nothing to apply)',
  );
} catch (error) {
  const message =
    error instanceof MigrationDriftError
      ? error.message
      : `migration failed: ${(error as Error).message}`;
  process.stderr.write(`[migrate] ${message}\n`);
  process.exit(1);
}
