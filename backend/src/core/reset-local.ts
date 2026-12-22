import { createDb, runMigrations } from '@systemcraft/db';
import { paths } from './config/paths.js';

// `pnpm db:reset`: drops every table and re-applies the migrations. Local databases only; not part of
// the image (no tsup entry).
const url = process.env.DATABASE_URL;
const host = url ? new URL(url).hostname : '';
if (process.env.APP_ENV !== 'local' || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
  process.stderr.write('[db:reset] refused: only APP_ENV=local with a database on this machine\n');
  process.exit(1);
}

const handle = createDb(url!, { max: 1 });
try {
  await handle.pool.query(
    'DROP SCHEMA IF EXISTS public, drizzle, pgboss CASCADE; CREATE SCHEMA public;',
  );
} finally {
  await handle.close();
}
const applied = await runMigrations(url!, paths.migrations);
process.stdout.write(`database reset; applied: ${applied.join(', ')}\n`);
