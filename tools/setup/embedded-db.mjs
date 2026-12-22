// Embedded PostgreSQL 16 for laptops without Docker (PLT-FR-21). Real PostgreSQL binaries from the
// pinned `embedded-postgres` package, data in .toolchain/pgdata, listening on 127.0.0.1 only.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
export async function startEmbeddedDb(db, { quiet = true } = {}) {
  if (!(await portFree(db.port))) {
    throw new Error(
      `Port ${db.port} is in use. Stop the other PostgreSQL, or set EMBEDDED_PG_PORT in .env to a free port.`,
    );
  }
  const logs = [];
  const pg = new EmbeddedPostgres({
    databaseDir: db.dir,
    user: USER,
    password: password(db),
    port: db.port,
    persistent: true,
    authMethod: 'scram-sha-256',
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: (line) => (quiet ? logs.push(String(line)) : console.log(String(line).trimEnd())),
    onError: (line) => logs.push(String(line)),
  });
  try {
    if (!db.initialised) await pg.initialise();
    await pg.start();
    const client = pg.getPgClient('postgres', '127.0.0.1');
    await client.connect();
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      DATABASE,
    ]);
    await client.end();
    if (!rowCount) await pg.createDatabase(DATABASE);
  } catch (error) {
    console.error(logs.slice(-20).join('\n'));
    await pg.stop().catch(() => undefined);
    throw error;
  }
  return {
    url: embeddedUrl(db),
    // pg.stop() waits for an exit event, so it would hang if Ctrl+C already stopped PostgreSQL.
    stop: async () => {
      if (pg.process && pg.process.exitCode === null && pg.process.signalCode === null) {
        await pg.stop();
      }
    },
  };
}
