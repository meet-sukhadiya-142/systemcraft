import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { arch, platform, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { REPO_ROOT } from './paths.js';

// The embedded PostgreSQL 16 for local development without Docker (PLT-13, PLT-FR-21): real PostgreSQL binaries from
// the pinned `embedded-postgres` platform packages, driven through initdb and pg_ctl so start, stop and status behave the
// same on macOS, Linux and Windows. It runs only on APP_ENV=local, listens on 127.0.0.1 only and keeps its data in
// EMBEDDED_PG_DIR (default .toolchain/pgdata, git-ignored). Passwords come from .env and are never printed.

export const PG_MAJOR = '16';
export const DEFAULT_PORT = 5432;
export const DEFAULT_DIR = '.toolchain/pgdata';
export const APP_ROLE = 'systemcraft';
export const APP_DATABASE = 'systemcraft';
const SUPERUSER = 'postgres';

export type EmbeddedConfig = {
  dataDir: string;
  logFile: string;
  port: number;
  appPassword: string;
  superuserPassword: string;
};

export class SetupError extends Error {
  constructor(
    message: string,
    readonly fix: string,
  ) {
    super(message);
    this.name = 'SetupError';
  }
}

/** The embedded database's settings from the merged environment, validated against PLT-13's bounds. */
export function embeddedConfig(env: Readonly<Record<string, string | undefined>>): EmbeddedConfig {
  const portText = env['EMBEDDED_PG_PORT'] ?? String(DEFAULT_PORT);
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new SetupError(
      'EMBEDDED_PG_PORT must be an integer from 1024 to 65535',
      'Fix EMBEDDED_PG_PORT in .env',
    );
  }
  const dataDir = resolve(REPO_ROOT, env['EMBEDDED_PG_DIR'] ?? DEFAULT_DIR);
  const inside = relative(REPO_ROOT, dataDir);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw new SetupError(
      'EMBEDDED_PG_DIR must be a folder inside the repository',
      `Use a git-ignored folder such as ${DEFAULT_DIR}`,
    );
  }
  const appPassword = env['SYSTEMCRAFT_DB_PASSWORD'] ?? '';
  const superuserPassword = env['POSTGRES_PASSWORD'] ?? '';
  for (const [name, value] of [
    ['SYSTEMCRAFT_DB_PASSWORD', appPassword],
    ['POSTGRES_PASSWORD', superuserPassword],
  ] as const) {
    if (value === '' || value.startsWith('<')) {
      throw new SetupError(
        `${name} is not set in .env`,
        'Run the setup again: ./scripts/setup.sh (macOS, Linux) or .\\scripts\\setup.ps1 (Windows)',
      );
    }
  }
  return { dataDir, logFile: `${dataDir}.log`, port, appPassword, superuserPassword };
}

/** postgres://systemcraft:…@127.0.0.1:<port>/systemcraft, the URL the server receives (never printed). */
export function embeddedDatabaseUrl(config: EmbeddedConfig): string {
  return `postgres://${APP_ROLE}:${encodeURIComponent(config.appPassword)}@127.0.0.1:${config.port}/${APP_DATABASE}`;
}

type Binaries = { initdb: string; pg_ctl: string };

/** The platform package `embedded-postgres` itself would load (its dist/binary.js mapping). */
async function binaries(): Promise<Binaries> {
  const key = `${platform()}-${arch()}`;
  const packages: Record<string, string> = {
    'darwin-arm64': '@embedded-postgres/darwin-arm64',
    'darwin-x64': '@embedded-postgres/darwin-x64',
    'linux-x64': '@embedded-postgres/linux-x64',
    'linux-arm64': '@embedded-postgres/linux-arm64',
    'linux-arm': '@embedded-postgres/linux-arm',
    'linux-ia32': '@embedded-postgres/linux-ia32',
    'linux-ppc64': '@embedded-postgres/linux-ppc64',
    'win32-x64': '@embedded-postgres/windows-x64',
  };
  const name = packages[key];
  if (name === undefined) {
    throw new SetupError(
      `The embedded PostgreSQL has no build for ${key}`,
      'Set DATABASE_URL in .env to your own PostgreSQL 16, or use Docker: pnpm db:up',
    );
  }
  let loaded: Partial<Binaries>;
  try {
    // The platform packages are optional dependencies of embedded-postgres, so resolve them from there.
    const requireFromLib = createRequire(
      createRequire(import.meta.url).resolve('embedded-postgres'),
    );
    loaded = (await import(pathToFileURL(requireFromLib.resolve(name)).href)) as Partial<Binaries>;
  } catch {
    throw new SetupError(
      `${name} is not installed`,
      'Run pnpm install --frozen-lockfile (it installs the PostgreSQL binaries for this machine)',
    );
  }
  if (loaded.initdb === undefined || loaded.pg_ctl === undefined) {
    throw new SetupError(`${name} does not export initdb and pg_ctl`, 'Reinstall: pnpm install');
  }
  // The exported paths are complete on every platform (initdb.exe and pg_ctl.exe on Windows).
  return { initdb: loaded.initdb, pg_ctl: loaded.pg_ctl };
}

type RunResult = { code: number; output: string };

function run(command: string, args: string[]): Promise<RunResult> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.on('error', fail);
    child.on('close', (code) => done({ code: code ?? 1, output }));
  });
}

/**
 * Runs a command with its output in a file instead of pipes, and waits for it to exit. `pg_ctl start` needs this: on
 * Windows the server it launches inherits pg_ctl's handles, so pipes would stay open for as long as the server runs.
 */
async function runWithOutputFile(
  command: string,
  args: string[],
  outputFile: string,
): Promise<RunResult> {
  const fd = openSync(outputFile, 'w');
  try {
    const code = await new Promise<number>((done, fail) => {
      const child = spawn(command, args, { stdio: ['ignore', fd, fd], windowsHide: true });
      child.on('error', fail);
      child.on('exit', (exitCode) => done(exitCode ?? 1));
    });
    return { code, output: readFileSync(outputFile, 'utf8') };
  } finally {
    closeSync(fd);
  }
}

/** True when the data folder holds an initialised PostgreSQL 16 cluster. */
export function isInitialised(config: EmbeddedConfig): boolean {
  const versionFile = join(config.dataDir, 'PG_VERSION');
  if (!existsSync(versionFile)) {
    return false;
  }
  const version = readFileSync(versionFile, 'utf8').trim();
  if (version !== PG_MAJOR) {
    throw new SetupError(
      `The embedded database in ${relative(REPO_ROOT, config.dataDir)} is PostgreSQL ${version}, not ${PG_MAJOR}`,
      'Reset it (this deletes local data): pnpm db:reset',
    );
  }
  return true;
}

/** True while a server runs on this data folder (pg_ctl status exits 0). */
export async function isRunning(config: EmbeddedConfig): Promise<boolean> {
  if (!isInitialised(config)) {
    return false;
  }
  const { pg_ctl } = await binaries();
  return (await run(pg_ctl, ['status', '-D', config.dataDir])).code === 0;
}

/** True when nothing listens on 127.0.0.1:<port>. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () =>
      server.close(() => done(true)),
    );
  });
}

async function withSuperuser<T>(
  config: EmbeddedConfig,
  body: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({
    host: '127.0.0.1',
    port: config.port,
    user: SUPERUSER,
    password: config.superuserPassword,
    database: 'postgres',
  });
  await client.connect();
  try {
    return await body(client);
  } finally {
    await client.end();
  }
}

/** Creates the cluster (initdb, scram-sha-256, UTF-8, C locale), listening on the loopback only. */
export async function initialise(config: EmbeddedConfig): Promise<void> {
  const { initdb } = await binaries();
  await mkdir(dirname(config.dataDir), { recursive: true });
  const pwfile = join(tmpdir(), `systemcraft-pg-${randomBytes(8).toString('hex')}`);
  await writeFile(pwfile, `${config.superuserPassword}\n`, { mode: 0o600 });
  try {
    const result = await run(initdb, [
      '-D',
      config.dataDir,
      '-U',
      SUPERUSER,
      '--auth=scram-sha-256',
      `--pwfile=${pwfile}`,
      '--encoding=UTF8',
      '--locale=C',
    ]);
    if (result.code !== 0) {
      await rm(config.dataDir, { recursive: true, force: true });
      throw new SetupError(
        `initdb failed: ${lastLines(result.output)}`,
        'Check free disk space, then run the setup again',
      );
    }
  } finally {
    await rm(pwfile, { force: true });
  }
  // Local only: no network listener beyond the loopback and no Unix socket that could clash with another server.
  await appendFile(
    join(config.dataDir, 'postgresql.conf'),
    "\n# SystemCraft embedded database (PLT-13)\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\n",
  );
}

/**
 * The least-privilege `systemcraft` role owning database `systemcraft`, as database/init/01-systemcraft.sh creates for
 * the Compose `db` service. Idempotent, and run on every start, so a setup interrupted after initdb heals on the next run.
 */
async function ensureAppRole(config: EmbeddedConfig): Promise<void> {
  await withSuperuser(config, async (client) => {
    const role = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
    if (role.rowCount === 0) {
      await client.query(
        `CREATE ROLE ${APP_ROLE} LOGIN PASSWORD ${client.escapeLiteral(config.appPassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE`,
      );
    }
    const db = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [APP_DATABASE]);
    if (db.rowCount === 0) {
      await client.query(`CREATE DATABASE ${APP_DATABASE} OWNER ${APP_ROLE}`);
    }
  });
}

export function portInUse(port: number): SetupError {
  return new SetupError(
    `Port ${port} is already in use (another PostgreSQL?), so the embedded PostgreSQL cannot start`,
    `Set EMBEDDED_PG_PORT=${port === DEFAULT_PORT ? 5433 : port + 1} (any free port) in .env, or stop the other service`,
  );
}

function lastLines(text: string, count = 3): string {
  return text.trim().split(/\r?\n/).slice(-count).join(' | ');
}

/** Starts the server on EMBEDDED_PG_PORT and waits until it accepts connections. */
export async function start(config: EmbeddedConfig): Promise<void> {
  if (!(await portIsFree(config.port))) {
    throw portInUse(config.port);
  }
  const { pg_ctl } = await binaries();
  await rm(config.logFile, { force: true });
  const result = await runWithOutputFile(
    pg_ctl,
    [
      'start',
      '-D',
      config.dataDir,
      '-l',
      config.logFile,
      '-o',
      `-p ${config.port}`,
      '-w',
      '-t',
      '60',
    ],
    `${config.dataDir}.pg_ctl.log`,
  );
  if (result.code !== 0) {
    const log = existsSync(config.logFile) ? await readFile(config.logFile, 'utf8') : '';
    throw new SetupError(
      `The embedded PostgreSQL did not start: ${lastLines(log || result.output)}`,
      `See ${relative(REPO_ROOT, config.logFile)}; if the data is damaged, pnpm db:reset recreates it (deletes local data)`,
    );
  }
}

/** Fast shutdown: open transactions roll back, nothing committed is lost. */
export async function stop(config: EmbeddedConfig): Promise<void> {
  const { pg_ctl } = await binaries();
  const result = await run(pg_ctl, ['stop', '-D', config.dataDir, '-m', 'fast', '-w', '-t', '60']);
  if (result.code !== 0 && (await isRunning(config))) {
    throw new SetupError(
      `The embedded PostgreSQL did not stop: ${lastLines(result.output)}`,
      `Stop it with: pg_ctl stop -D "${config.dataDir}"`,
    );
  }
}

export type DatabaseSession = {
  databaseUrl: string;
  /** 'external' (DATABASE_URL), or 'embedded' (started here, or already running elsewhere). */
  source: 'external' | 'embedded';
  /** Stops the embedded server if this session started it. */
  release(): Promise<void>;
};

export type EnsureOptions = {
  /** Create the cluster when it does not exist yet (setup, db:migrate); otherwise a missing cluster is an error. */
  initialise: boolean;
};

/**
 * The database for a local command: DATABASE_URL when set; otherwise, on APP_ENV=local, the embedded server (initialised
 * if allowed, started unless it already runs, for example under `pnpm dev`).
 */
export async function ensureDatabase(
  env: Readonly<Record<string, string | undefined>>,
  options: EnsureOptions,
): Promise<DatabaseSession> {
  const external = env['DATABASE_URL'];
  if (external !== undefined && external !== '') {
    return { databaseUrl: external, source: 'external', release: async () => {} };
  }
  const appEnv = env['APP_ENV'] ?? 'local';
  if (appEnv !== 'local') {
    throw new SetupError(
      `DATABASE_URL is required on APP_ENV=${appEnv}`,
      'The embedded PostgreSQL runs only on APP_ENV=local; preview and T1 use the Compose db service',
    );
  }
  const config = embeddedConfig(env);
  const initialised = isInitialised(config);
  if (initialised && (await isRunning(config))) {
    return {
      databaseUrl: embeddedDatabaseUrl(config),
      source: 'embedded',
      release: async () => {},
    };
  }
  if (!initialised && !options.initialise) {
    throw new SetupError(
      'The embedded PostgreSQL is not set up yet',
      'Run the setup: ./scripts/setup.sh (macOS, Linux) or .\\scripts\\setup.ps1 (Windows)',
    );
  }
  if (!(await portIsFree(config.port))) {
    throw portInUse(config.port);
  }
  if (!initialised) {
    await initialise(config);
  }
  await start(config);
  try {
    await ensureAppRole(config);
  } catch (error) {
    await stop(config);
    // 28P01: the cluster was created with other passwords than .env holds now (for example a recreated .env).
    if ((error as { code?: unknown }).code === '28P01') {
      throw new SetupError(
        `The embedded database in ${relative(REPO_ROOT, config.dataDir)} was created with other passwords than .env holds (was .env recreated?)`,
        'Restore the previous .env, or reset the database (deletes local data): pnpm db:reset',
      );
    }
    throw error;
  }
  return {
    databaseUrl: embeddedDatabaseUrl(config),
    source: 'embedded',
    release: () => stop(config),
  };
}
