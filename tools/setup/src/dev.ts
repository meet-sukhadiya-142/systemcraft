import type { ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pendingMigrations } from '@systemcraft/db';
import { startCommand, stopTree } from './child.js';
import { ensureDatabase, SetupError, type DatabaseSession } from './embedded-db.js';
import { localEnv } from './env-file.js';
import { REPO_ROOT } from './paths.js';

// `pnpm dev` (PLT-13, PLT-FR-21): the server (tsx watch, :3000) and the web app (Vite, :5173, proxying /api to :3000).
// On APP_ENV=local without DATABASE_URL it first starts the embedded PostgreSQL and passes its URL to the server process
// only; Ctrl+C stops the web app and the server (which shuts down gracefully, PLT-11), then the database.

const SHUTDOWN_WAIT_MS = 20_000;

function prefixed(child: ChildProcess, label: string): void {
  for (const stream of [child.stdout, child.stderr]) {
    if (stream !== null) {
      createInterface({ input: stream }).on('line', (line) => {
        process.stdout.write(`${label} ${line}\n`);
      });
    }
  }
}

function exited(child: ChildProcess): Promise<void> {
  return child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((done) => child.once('exit', () => done()));
}

async function main(): Promise<void> {
  const env = localEnv();
  const session: DatabaseSession = await ensureDatabase(env, { initialise: false });
  console.log(
    session.source === 'external'
      ? '[db]     using DATABASE_URL from .env'
      : '[db]     embedded PostgreSQL 16 is running on 127.0.0.1',
  );
  try {
    const status = await pendingMigrations({ databaseUrl: session.databaseUrl });
    if (status.drifted.length > 0) {
      console.log(
        `[db]     migrations drifted: ${status.drifted.join('; ')}; /readyz will report it`,
      );
    } else if (status.pending > 0) {
      console.log(`[db]     ${status.pending} migration(s) pending: run pnpm db:migrate`);
    }
  } catch (error) {
    await session.release();
    throw new SetupError(
      `Cannot reach the database: ${error instanceof Error ? error.message : String(error)}`,
      'Run pnpm run doctor for the failing check',
    );
  }

  const childEnv = { ...process.env, DATABASE_URL: session.databaseUrl, FORCE_COLOR: '1' };
  const options = { cwd: REPO_ROOT, env: childEnv, detached: process.platform !== 'win32' };
  const children = [
    {
      label: '[server]',
      child: startCommand('pnpm', ['--silent', '--filter', '@systemcraft/server', 'dev'], options),
    },
    {
      label: '[web]   ',
      child: startCommand('pnpm', ['--silent', '--filter', '@systemcraft/web', 'dev'], options),
    },
  ];
  for (const { child, label } of children) {
    prefixed(child, label);
  }
  console.log(
    '[dev]    web app http://localhost:5173 · API http://localhost:3000 · Ctrl+C stops everything',
  );

  let stopping = false;
  const shutdown = async (reason: string): Promise<void> => {
    if (stopping) {
      return;
    }
    stopping = true;
    console.log(`[dev]    stopping (${reason})`);
    for (const { child } of children) {
      stopTree(child, 'SIGINT');
    }
    const timer = setTimeout(() => {
      for (const { child } of children) {
        stopTree(child, 'SIGKILL');
      }
    }, SHUTDOWN_WAIT_MS);
    await Promise.all(children.map(({ child }) => exited(child)));
    clearTimeout(timer);
    await session.release();
    console.log('[dev]    stopped');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('Ctrl+C'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  for (const { child, label } of children) {
    child.once(
      'exit',
      (code) => void shutdown(`${label.trim()} exited with code ${code ?? 'null'}`),
    );
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof SetupError
      ? `✗ ${error.message}\n  Fix: ${error.fix}`
      : `✗ ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
