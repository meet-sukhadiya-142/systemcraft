// Starts the built server for the Playwright journeys: `playwright.config.ts` runs it through with-db.mjs,
// which sets DATABASE_URL. It uses its own database, recreated on every run, and simulated AI, so the
// journeys never touch development data or a paid model.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const { Client } = createRequire(join(root, 'database', 'package.json'))('pg');
const DATABASE = 'systemcraft_e2e';
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error(
    'The journeys drop and recreate a database, so they only run on a local PostgreSQL.',
  );
}

const admin = new Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DATABASE}`);
await admin.end();

url.pathname = `/${DATABASE}`;
const backend = join(root, 'backend');
const env = {
  ...process.env,
  DATABASE_URL: url.href,
  APP_ENV: 'local',
  LLM_TRANSPORT: 'fixture',
  // A developer's own provider in .env must neither be used nor stop the server from starting.
  LLM_PRESET: '',
  LLM_BASE_URL: '',
  LLM_API_KEY: '',
  LLM_API_KEY_DEMO: '',
  LLM_MODEL_ROUTES: '',
  LLM_CA_BUNDLE: '',
  LLM_TOKEN_PARAM: '',
  LLM_BUDGET_USD: '',
  LOG_LEVEL: 'warn',
};
const migrated = spawnSync(process.execPath, ['dist/core/migrate.js'], {
  cwd: backend,
  env,
  stdio: 'inherit',
});
if (migrated.status !== 0) process.exit(migrated.status ?? 1);

const server = spawn(process.execPath, ['dist/main.js'], { cwd: backend, env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 0));
