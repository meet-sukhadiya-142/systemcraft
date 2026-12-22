// Embedded PostgreSQL 16 for laptops without Docker (PLT-FR-21). Real PostgreSQL binaries from the
// pinned `embedded-postgres` package, data in .toolchain/pgdata, listening on 127.0.0.1 only.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { portFree } from './lib.mjs';

// embedded-postgres registers exit-hook handlers that stop the cluster and then call process.exit,
// racing the caller's own shutdown (dev.mjs must stop the app before the database). Every caller
// stops the database itself, so those handlers are removed again.
const HOOKED_EVENTS = ['SIGINT', 'SIGTERM', 'beforeExit', 'exit', 'message'];
const existing = new Map(HOOKED_EVENTS.map((event) => [event, process.listeners(event)]));
const { default: EmbeddedPostgres } = await import('embedded-postgres');
for (const event of HOOKED_EVENTS) {
  for (const listener of process.listeners(event)) {
    if (!existing.get(event).includes(listener)) process.removeListener(event, listener);
  }
}

// The server is started and stopped with pg_ctl rather than the package's start() and stop(), which run
// postgres directly. On Windows only pg_ctl drops administrator rights, and PostgreSQL refuses to run
// with them (an elevated terminal, CI runners). pg_ctl also waits for readiness and writes a log file.
// That restricted server cannot write files an elevated process created, so its log lives in the data
// folder (created by initdb, also restricted) and is never created here; pg_ctl's own messages go to
// a separate file.
const binaries = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
const platform = process.platform === 'win32' ? 'windows' : process.platform;
const { pg_ctl: PG_CTL } = await import(
  pathToFileURL(binaries.resolve(`@embedded-postgres/${platform}-${process.arch}`)).href
);

/** Runs pg_ctl with its own output appended to `log`; resolves to the exit code. */
function pgCtl(args, log, timeoutMs) {
  const fd = openSync(log, 'a');
  return new Promise((resolve) => {
    // Waits for 'exit', not 'close': the server it starts may keep inherited handles open.
    const child = spawn(PG_CTL, args, { stdio: ['ignore', fd, fd], windowsHide: true });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      closeSync(fd);
      resolve(code);
    };
    child.on('error', () => done(-1));
    child.on('exit', (code) => done(code ?? -1));
  });
}

const logTail = (log) =>
  existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split(/\r?\n/).slice(-20).join('\n') : '';

const USER = 'systemcraft';
const DATABASE = 'systemcraft';

function password(db) {
  if (!existsSync(db.passwordFile)) {
    writeFileSync(db.passwordFile, randomBytes(24).toString('base64url'), { mode: 0o600 });
  }
  return readFileSync(db.passwordFile, 'utf8').trim();
}

/** The URL of the embedded server, whether or not this process started it. */
export const embeddedUrl = (db) =>
  `postgres://${USER}:${encodeURIComponent(password(db))}@127.0.0.1:${db.port}/${DATABASE}`;

/** Starts the embedded server (initialising it on first use) and returns its URL and a stop function. */
export async function startEmbeddedDb(db) {
  if (!(await portFree(db.port))) {
    throw new Error(
      `Port ${db.port} is in use. Stop the other PostgreSQL, or set EMBEDDED_PG_PORT in .env to a free port.`,
    );
  }
  const log = `${db.dir}.log`;
  const serverLog = join(db.dir, 'server.log');
  const logs = [];
  const pg = new EmbeddedPostgres({
    databaseDir: db.dir,
    user: USER,
    password: password(db),
    port: db.port,
    persistent: true,
    authMethod: 'scram-sha-256',
    // UTF-8 like the Compose and VM databases. Windows locales use code pages such as WIN1252, which
    // cannot store text like "→", so Windows clusters use the C locale.
    initdbFlags: ['--encoding=UTF8', ...(process.platform === 'win32' ? ['--locale=C'] : [])],
    onLog: (line) => logs.push(String(line)),
    onError: (line) => logs.push(String(line)),
  });
  let running = false;
  const stop = async () => {
    if (!running) return;
    const code = await pgCtl(['stop', '-D', db.dir, '-m', 'fast', '-w', '-t', '30'], log, 60_000);
    // 3 from status means not running, for example when Ctrl+C already stopped it.
    if (code !== 0 && (await pgCtl(['status', '-D', db.dir], log, 15_000)) !== 3) {
      throw new Error(`pg_ctl stop exited with ${code}; see ${log}`);
    }
    running = false;
  };
  try {
    if (!db.initialised) await pg.initialise();
    writeFileSync(log, '');
    rmSync(serverLog, { force: true });
    const options = `-p ${db.port} -c listen_addresses=127.0.0.1`;
    running = true;
    const code = await pgCtl(
      ['start', '-D', db.dir, '-l', serverLog, '-o', options, '-w', '-t', '60'],
      log,
      90_000,
    );
    if (code !== 0)
      throw new Error(`PostgreSQL did not start (pg_ctl exited with ${code}); see ${serverLog}`);
    const client = pg.getPgClient('postgres', '127.0.0.1');
    await client.connect();
    try {
      const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
        DATABASE,
      ]);
      if (!rowCount) await client.query(`CREATE DATABASE ${DATABASE}`);
    } finally {
      await client.end();
    }
  } catch (error) {
    console.error(
      [...logs.slice(-20), logTail(log), logTail(serverLog)].filter(Boolean).join('\n'),
    );
    await stop().catch(() => undefined);
    throw error;
  }
  return { url: embeddedUrl(db), stop };
}
