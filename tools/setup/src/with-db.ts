import { runCommand, startCommand } from './child.js';
import { ensureDatabase, isInitialised, embeddedConfig, SetupError } from './embedded-db.js';
import { localEnv } from './env-file.js';

// Runs one command with DATABASE_URL pointing at a database (PLT-13): the one in .env, or else the embedded PostgreSQL,
// started for the command and stopped afterwards unless it was already running (for example under `pnpm dev`).
//
//   tsx tools/setup/src/with-db.ts <command> [args…]                 pnpm db:migrate, pnpm samples:load
//   tsx tools/setup/src/with-db.ts --if-available <command> [args…]  pnpm test: no database set up → run without one
//
// The database URL is passed to the command's environment only and is never printed.

const argv = process.argv.slice(2);
const ifAvailable = argv[0] === '--if-available';
const [command, ...args] = ifAvailable ? argv.slice(1) : argv;
if (command === undefined) {
  console.error('usage: with-db.ts [--if-available] <command> [args…]');
  process.exit(2);
}

function embeddedReady(env: Record<string, string | undefined>): boolean {
  try {
    return (env['APP_ENV'] ?? 'local') === 'local' && isInitialised(embeddedConfig(env));
  } catch {
    return false;
  }
}

async function main(): Promise<number> {
  const env = localEnv();
  const hasUrl = (env['DATABASE_URL'] ?? '') !== '';
  if (ifAvailable && !hasUrl && !embeddedReady(env)) {
    return runCommand(command as string, args, process.env);
  }
  const session = await ensureDatabase(env, { initialise: !ifAvailable });
  try {
    return await new Promise<number>((resolve, reject) => {
      const child = startCommand(command as string, args, {
        stdio: 'inherit',
        env: { ...process.env, DATABASE_URL: session.databaseUrl },
      });
      // A terminal's Ctrl+C reaches the whole process group; a signal sent to this wrapper alone is passed on, so the
      // command always stops first and the database after it.
      const forward = (signal: NodeJS.Signals) => () => {
        child.kill(signal);
      };
      process.on('SIGINT', forward('SIGINT'));
      process.on('SIGTERM', forward('SIGTERM'));
      child.on('error', reject);
      child.on('close', (code, signal) => resolve(code ?? (signal === null ? 1 : 128)));
    });
  } finally {
    await session.release();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof SetupError) {
      console.error(`✗ ${error.message}\n  Fix: ${error.fix}`);
    } else {
      console.error(error instanceof Error ? error.message : String(error));
    }
    process.exit(1);
  },
);
