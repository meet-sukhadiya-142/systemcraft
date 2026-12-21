import { migrate } from '../src/migrate.js';

// `pnpm db:migrate` on a laptop: applies the committed migrations to DATABASE_URL (the root script starts the embedded
// PostgreSQL first when DATABASE_URL is unset). The image runs the same migrator as `node dist/core/migrate.js`.
// Only DATABASE_URL is read, and its value is never printed.

const databaseUrl = process.env['DATABASE_URL'];
if (databaseUrl === undefined || databaseUrl === '') {
  console.error(
    'db:migrate: DATABASE_URL is not set (run it through `pnpm db:migrate` from the repository root)',
  );
  process.exit(1);
}
try {
  const { applied } = await migrate({ databaseUrl });
  console.log(
    applied === 0
      ? 'db:migrate: migrations up to date'
      : `db:migrate: applied ${applied} migration(s)`,
  );
} catch (error) {
  console.error(`db:migrate: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
