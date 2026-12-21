import { runCommand } from './child.js';
import { ensureDatabase, type DatabaseSession } from './embedded-db.js';

// Setup step 5 and `pnpm db:reset` (PLT-13): make sure the database exists, apply the migrations and load the sample
// projects, in one database session. Every step is idempotent, so running it again changes nothing.

export async function prepareDatabase(env: Record<string, string | undefined>): Promise<void> {
  const session: DatabaseSession = await ensureDatabase(env, { initialise: true });
  try {
    const childEnv = { ...process.env, DATABASE_URL: session.databaseUrl };
    console.log(
      session.source === 'external'
        ? '  using DATABASE_URL from .env'
        : '  using the embedded PostgreSQL 16 (.toolchain/pgdata unless EMBEDDED_PG_DIR is set)',
    );
    if (
      (await runCommand(
        'pnpm',
        ['--silent', '--filter', '@systemcraft/db', 'migrate'],
        childEnv,
      )) !== 0
    ) {
      throw new Error('the migrations failed (see above)');
    }
    if (
      (await runCommand(
        'pnpm',
        ['--silent', '--filter', '@systemcraft/server', 'samples:load'],
        childEnv,
      )) !== 0
    ) {
      throw new Error('loading the sample projects failed (see above)');
    }
  } finally {
    await session.release();
  }
}
