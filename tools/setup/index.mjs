// `node tools/setup/index.mjs`: the cross-platform part of the one-command setup (PLT-13).
// scripts/setup.sh and scripts/setup.ps1 install Node and pnpm into .toolchain/ and then run this.
// Safe to re-run: every step checks before it changes anything, and no secret is ever printed.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runDoctor } from './doctor.mjs';
import {
  ENV_FILE,
  PUBLIC_REGISTRY,
  ROOT,
  bold,
  commands,
  box,
  cyan,
  dim,
  elapsed,
  embeddedDb,
  fail,
  info,
  isWindows,
  loadEnv,
  ok,
  output,
  pinned,
  run,
  step,
} from './lib.mjs';

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
  console.log(`Usage: node tools/setup/index.mjs [--skip-db]

Installs dependencies, writes .env with generated local secrets, initialises the embedded
PostgreSQL (unless DATABASE_URL is set in .env) and runs the doctor.

  --skip-db   do not initialise the embedded PostgreSQL`);
  process.exit(0);
}
const setupCommand = commands.setup;

// The pinned toolchain must be the one on PATH (the bootstrap scripts guarantee it).
if (process.versions.node.split('.')[0] !== pinned.node) {
  fail(
    `Node ${pinned.node} is required, this is ${process.version}.`,
    `Run ${setupCommand} first.`,
  );
}
const pnpmVersion = output('pnpm', ['--version']);
if (pnpmVersion !== pinned.pnpm) {
  fail(`pnpm ${pinned.pnpm} is required, found ${pnpmVersion ?? 'none'}.`, `Run ${setupCommand}.`);
}
// Public registry only, for this project only (REPO §2).
const registry = output('pnpm', ['config', 'get', 'registry'])?.replace(/\/?$/, '/');
if (registry !== PUBLIC_REGISTRY) {
  fail(
    `pnpm resolves the registry ${registry}; expected ${PUBLIC_REGISTRY}.`,
    'See SETUP-GUIDE §9.',
  );
}

// 1. Dependencies, exactly as locked.
step('Installing dependencies');
info(dim('pnpm install --frozen-lockfile'));
if (run('pnpm', ['install', '--frozen-lockfile']) !== 0) {
  fail('pnpm install failed.', 'Read the error above; re-running setup is safe.');
}
ok('Dependencies installed from the lockfile');

// 2. .env with generated local secrets. An existing .env is kept; only unfilled placeholders change.
step('Local configuration (.env)');
const secrets = {
  APP_ACCESS_CODE: () => randomBytes(15).toString('base64url'),
  SESSION_SECRET: () => randomBytes(32).toString('base64'),
  // Hex, so they are safe inside a postgres:// URL.
  POSTGRES_PASSWORD: () => randomBytes(16).toString('hex'),
  SYSTEMCRAFT_DB_PASSWORD: () => randomBytes(16).toString('hex'),
};
const created = !existsSync(ENV_FILE);
const source = readFileSync(created ? join(ROOT, '.env.example') : ENV_FILE, 'utf8');
const filledKeys = [];
const env = source.replace(/^([A-Z_]+)=<[^>\n]*>$/gm, (line, key) => {
  if (!secrets[key]) return line;
  filledKeys.push(key);
  return `${key}=${secrets[key]()}`;
});
if (created || filledKeys.length) writeFileSync(ENV_FILE, env, { mode: 0o600 });
if (!isWindows) chmodSync(ENV_FILE, 0o600);
ok(created ? 'Created .env from .env.example' : 'Kept your existing .env');
for (const key of filledKeys) ok(`Generated ${bold(key)} ${dim('(value not shown)')}`);
if (!isWindows) ok('.env is readable by you only (mode 600)');

// 3. Local database: the embedded PostgreSQL unless .env points at another one.
step('Local database');
const localEnv = loadEnv();
const db = embeddedDb(localEnv);
const { migrateCommand, withDatabase } = await import('./with-db.mjs');
const migrate = (url) => {
  const { status, output } = migrateCommand(localEnv, url);
  if (status !== 0)
    fail(`Migrations failed: ${output}`, 'See SETUP-GUIDE §9, or run pnpm db:migrate.');
  ok(`Migrations ${output.replace(/^migrations /, '')}`);
};
if (args.has('--skip-db')) {
  info('Skipped (--skip-db)');
} else {
  if (db.wanted) {
    info(`Embedded PostgreSQL 16 in ${cyan(db.dir.replace(ROOT, '.'))} on 127.0.0.1:${db.port}`);
  } else {
    info('DATABASE_URL is set in .env, so that database is used instead of the embedded one');
  }
  try {
    if (db.wanted && !db.initialised) {
      const { startEmbeddedDb } = await import('./embedded-db.mjs');
      await (await startEmbeddedDb(db)).stop();
      ok('Database initialised');
    }
    await withDatabase(localEnv, migrate);
  } catch (error) {
    fail(`Database step failed: ${error.message}`, 'Re-run setup, or see SETUP-GUIDE §9.');
  }
}

// 4. Check the result.
step('Health check (pnpm run doctor)');
const healthy = await runDoctor();
if (!healthy) {
  box('Setup finished with problems', ['Fix the items marked above, then re-run setup.'], 'fail');
  process.exit(1);
}
box(`${'Setup complete'} ${dim(`in ${elapsed()}`)}`, [
  `${bold('Start the app ')}   ${cyan(commands.dev)}`,
  `${bold('Web app       ')}   ${cyan('http://localhost:5173')}`,
  `${bold('Server health ')}   ${cyan('http://localhost:3000/healthz')}`,
  `${bold('Check again   ')}   ${cyan(`${commands.run} pnpm run doctor`)}`,
  `${bold('Remove it all ')}   ${cyan(commands.teardown)}`,
]);
