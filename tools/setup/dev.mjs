// `pnpm dev`: web (Vite, 5173) and server (tsx watch, 3000) through Turborepo. On APP_ENV=local with
// no DATABASE_URL it first starts the embedded PostgreSQL 16 and stops it again on exit (PLT-FR-21).
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  ROOT,
  banner,
  bold,
  box,
  commands,
  cyan,
  dim,
  embeddedDb,
  error,
  fail,
  info,
  isWindows,
  loadEnv,
  ok,
  rule,
  warn,
} from './lib.mjs';

const env = loadEnv();
const db = embeddedDb(env);
let database;

banner('Development servers', 'Ctrl+C stops everything.');
if (db.wanted) {
  info(`Starting the embedded PostgreSQL 16 on 127.0.0.1:${db.port}`);
  try {
    const { startEmbeddedDb } = await import('./embedded-db.mjs');
    database = await startEmbeddedDb(db);
  } catch (cause) {
    fail(cause.message, `Run ${commands.run} pnpm run doctor to check this machine.`);
  }
  env.DATABASE_URL = database.url;
  ok(`Database ready ${dim(`(${db.dir.replace(ROOT, '.')})`)}`);
} else {
  ok('Using DATABASE_URL from .env');
}
box('Starting', [
  `${bold('Web app       ')}   ${cyan('http://localhost:5173')}`,
  `${bold('Server health ')}   ${cyan(`http://localhost:${env.PORT || 3000}/healthz`)}`,
  `${bold('Server ready  ')}   ${cyan(`http://localhost:${env.PORT || 3000}/readyz`)}`,
]);

const turbo = createRequire(import.meta.url).resolve('turbo/bin/turbo');
// On macOS and Linux turbo gets its own process group, so one signal reaches turbo and every task it
// started (turbo's Node wrapper does not forward signals). Windows delivers Ctrl+C to the whole console.
const child = spawn(
  process.execPath,
  [turbo, 'run', 'dev', '--ui=stream', ...process.argv.slice(2)],
  { cwd: ROOT, env, stdio: ['ignore', 'inherit', 'inherit'], detached: !isWindows },
);

let stopping = false;
function signalApp(signal) {
  try {
    if (!isWindows) process.kill(-child.pid, signal);
    // Windows already sent Ctrl+C to every console process (child.kill would terminate turbo
    // abruptly), so only a forced stop needs help there.
    else if (signal === 'SIGKILL') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  } catch {
    // Already stopped.
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (stopping) {
      warn('Forcing the development servers to stop');
      signalApp('SIGKILL');
      return;
    }
    stopping = true;
    console.log();
    info(`Stopping the development servers ${dim('(Ctrl+C again forces it)')}`);
    signalApp(signal);
  });
}

child.on('exit', async (code) => {
  console.log();
  rule();
  if (database) {
    info('Stopping the embedded PostgreSQL');
    await database
      .stop()
      .catch((error) => warn(`PostgreSQL did not stop cleanly: ${error.message}`));
  }
  if (stopping || code === 0) ok('Development servers stopped');
  else error(`The development servers exited with code ${code ?? 'unknown'}`);
  rule();
  // A requested stop is a clean exit; no process.exit, so pending output is flushed first.
  process.exitCode = stopping ? 0 : (code ?? 1);
});
