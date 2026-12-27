// Starts the server for an evaluation run, on its own database (`systemcraft_eval`, dropped and
// recreated on every start) so a run never touches development data. Modelled on tests/e2e/server.mjs.
//
//   node tools/eval/scripts/eval-server.mjs --fixture [--port 3100] [--database systemcraft_eval] [--tsx]
//   node tools/eval/scripts/eval-server.mjs --live [--port 3100] [--database systemcraft_eval] [--tsx]
//   [--app-env local|preview] — preview mimics the VM: fixture AI only, APP_ACCESS_CODE required.
//
// The built server under backend/dist runs by default; `--tsx` runs the TypeScript sources instead
// (same code, for machines whose esbuild binary cannot rebuild dist/). It prints the DATABASE_URL to
// pass as `--db-url` to `pnpm eval ai`.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..', '..');
const args = process.argv.slice(2);
const mode = args.includes('--live') ? 'live' : 'fixture';
const tsx = args.includes('--tsx');
const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 3100;
const database = args.includes('--database')
  ? args[args.indexOf('--database') + 1]
  : 'systemcraft_eval';
if (!/^[a-z_][a-z0-9_]*$/.test(database)) throw new Error(`unsafe --database "${database}"`);
const appEnv = args.includes('--app-env') ? args[args.indexOf('--app-env') + 1] : 'local';
if (!['local', 'preview'].includes(appEnv))
  throw new Error(`--app-env must be local or preview, got "${appEnv}"`);

const backend = join(root, 'backend');
const require_ = createRequire(join(backend, 'package.json'));
const tsxCli = tsx
  ? join(require_.resolve('tsx/package.json').replace(/package\.json$/, ''), 'dist/cli.mjs')
  : undefined;
const entry = (name) =>
  tsx
    ? [process.execPath, tsxCli, `src/${name}.ts`]
    : [process.execPath, undefined, `dist/${name}.js`];
if (!tsx && !existsSync(join(backend, 'dist/main.js'))) {
  throw new Error(
    'backend/dist is missing: run `pnpm --filter @systemcraft/server build`, or pass --tsx',
  );
}

const { Client } = createRequire(join(root, 'database', 'package.json'))('pg');
const DATABASE = database;
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error(
    'The eval script drops and recreates a database, so it only runs on a local PostgreSQL.',
  );
}

const admin = new Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DATABASE}`);
await admin.end();

url.pathname = `/${DATABASE}`;
const blank = {
  LLM_PRESET: '',
  LLM_BASE_URL: '',
  LLM_API_KEY: '',
  LLM_API_KEY_DEMO: '',
  LLM_MODEL_ROUTES: '',
  LLM_CA_BUNDLE: '',
  LLM_TOKEN_PARAM: '',
  LLM_BUDGET_USD: '',
};
const env = {
  ...process.env,
  DATABASE_URL: url.href,
  APP_ENV: appEnv,
  PORT: String(port),
  // The automatic review would double a draft's model calls; the eval submits its own review cases.
  REVIEW_AUTORUN: 'false',
  LOG_LEVEL: 'warn',
  ...(mode === 'fixture'
    ? { LLM_TRANSPORT: 'fixture', ...blank }
    : {
        // --live keeps .env's provider settings; the CA bundle comes from the calling environment.
        LLM_CA_BUNDLE: process.env.LLM_CA_BUNDLE ?? '',
      }),
};

const [nodeBin, , migrateEntry] = entry('core/migrate');
const migrated = spawnSync(nodeBin, [...(tsxCli ? [tsxCli] : []), migrateEntry], {
  cwd: backend,
  env,
  stdio: 'inherit',
});
if (migrated.status !== 0) process.exit(migrated.status ?? 1);

console.log(`eval server (${mode}${tsx ? ', tsx' : ''}) on http://localhost:${port}`);
console.log(`--db-url ${url.href}`);

const mainEntry = tsx ? 'src/main.ts' : 'dist/main.js';
const server = spawn(nodeBin, [...(tsxCli ? [tsxCli] : []), mainEntry], {
  cwd: backend,
  env,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 0));
