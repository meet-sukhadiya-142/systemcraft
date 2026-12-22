// Runs a command with DATABASE_URL pointing at the local database:
//   node tools/setup/with-db.mjs [--optional] <command> [args...]
// DATABASE_URL from the environment or .env wins. Otherwise (APP_ENV=local) the embedded PostgreSQL is
// used: the running one when `pnpm dev` already started it, else it is started and stopped around the
// command. Used by `pnpm db:migrate`, `pnpm db:reset`, `pnpm test` and setup. With --optional (tests),
// TEST_DATABASE_URL is used as is, and with no database at all the command runs without one, so the
// database suites skip instead of failing; under CI (CI=true) a missing database is an error instead.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, commands, embeddedDb, fail, info, isWindows, loadEnv, portFree } from './lib.mjs';

/** Calls `fn(url)` with a reachable database URL, starting the embedded PostgreSQL only if needed. */
export async function withDatabase(env, fn) {
  if (env.DATABASE_URL) return fn(env.DATABASE_URL);
  const db = embeddedDb(env);
  if (!db.wanted) {
    fail('DATABASE_URL is not set.', 'Set it in .env, or use APP_ENV=local for the embedded one.');
  }
  if (!db.initialised) {
    fail('The embedded PostgreSQL is not initialised yet.', `Run ${commands.setup} first.`);
  }
  const { embeddedUrl, startEmbeddedDb } = await import('./embedded-db.mjs');
  // A busy port with an initialised data folder means `pnpm dev` is running it: share that server.
  if (!(await portFree(db.port))) return fn(embeddedUrl(db));
  const server = await startEmbeddedDb(db);
  try {
    return await fn(server.url);
  } finally {
    await server.stop();
  }
}

/** Runs the server's migrate command from source (`--status` to only report). Output is captured. */
export function migrateCommand(env, url, args = []) {
  const backend = join(ROOT, 'backend');
  const result = spawnSync(
    process.execPath,
    [join(backend, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/core/migrate.ts', ...args],
    { cwd: backend, encoding: 'utf8', env: { ...env, DATABASE_URL: url } },
  );
  return { status: result.status ?? 1, output: `${result.stdout}${result.stderr}`.trim() };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const optional = argv[0] === '--optional';
  const [command, ...args] = optional ? argv.slice(1) : argv;
  if (!command) fail('Usage: node tools/setup/with-db.mjs [--optional] <command> [args...]');
  const env = loadEnv();
  // Async so this process stays alive to stop the embedded database after the command, also when the
  // command is a long-running server stopped with a signal. Ctrl+C and a closed terminal already reach
  // the whole process group; SIGTERM sent to this process alone is forwarded.
  const exec = (url) =>
    new Promise((resolve) => {
      const child = spawn(command, args, {
        cwd: ROOT,
        stdio: 'inherit',
        shell: isWindows,
        env: url ? { ...env, DATABASE_URL: url } : env,
      });
      const handlers = {
        SIGINT: () => {},
        SIGHUP: () => {},
        SIGTERM: () => child.kill('SIGTERM'),
      };
      for (const [signal, handler] of Object.entries(handlers)) process.on(signal, handler);
      const done = (code) => {
        for (const [signal, handler] of Object.entries(handlers)) process.off(signal, handler);
        resolve(code);
      };
      child.on('error', (error) => {
        info(`Could not run ${command}: ${error.message}`);
        done(1);
      });
      child.on('exit', (code) => done(code ?? 1));
    });
  const db = embeddedDb(env);
  if (
    optional &&
    (env.TEST_DATABASE_URL || (!env.DATABASE_URL && !(db.wanted && db.initialised)))
  ) {
    if (!env.TEST_DATABASE_URL && env.CI) {
      fail(
        'No database for the tests in CI.',
        'Set TEST_DATABASE_URL (the workflow uses a postgres:16 service).',
      );
    }
    if (!env.TEST_DATABASE_URL) info('No database configured: database tests will be skipped.');
    process.exitCode = await exec(env.DATABASE_URL);
  } else {
    process.exitCode = await withDatabase(env, exec);
  }
}
