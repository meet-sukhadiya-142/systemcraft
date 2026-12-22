// `pnpm run doctor`: checks this machine and prints a fix for every failure (PLT-FR-22).
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ENV_FILE,
  PUBLIC_REGISTRY,
  ROOT,
  TOOLCHAIN,
  banner,
  bold,
  commands,
  dim,
  embeddedDb,
  green,
  hint,
  isWindows,
  loadEnv,
  output,
  pinned,
  portFree,
  red,
  symbols,
  yellow,
} from './lib.mjs';

const setupCommand = commands.setup;

export async function runDoctor() {
  const groups = [];
  let current;
  const group = (title) => groups.push((current = { title, results: [] }));
  const check = (name, passed, fix, level = 'fail') =>
    current.results.push({ name, passed, fix, level });
  const env = loadEnv();

  group('Toolchain');
  check(
    `Node ${pinned.node} ${dim(`(${process.version})`)}`,
    process.versions.node.split('.')[0] === pinned.node,
    `Run ${setupCommand}.`,
  );
  check(
    'Node comes from .toolchain/',
    isWindows
      ? process.execPath.toLowerCase().startsWith(TOOLCHAIN.toLowerCase())
      : process.execPath.startsWith(TOOLCHAIN),
    `Using ${process.execPath}. Use ${commands.run} <command>, or run: ${commands.shellEnv}`,
    'warn',
  );
  const pnpmVersion = output('pnpm', ['--version']);
  check(
    `pnpm ${pinned.pnpm}`,
    pnpmVersion === pinned.pnpm,
    `Found ${pnpmVersion ?? 'none'}. Run ${setupCommand}.`,
  );
  const registry = output('pnpm', ['config', 'get', 'registry'])?.replace(/\/?$/, '/');
  check(
    `Registry ${dim(PUBLIC_REGISTRY)}`,
    registry === PUBLIC_REGISTRY,
    `pnpm uses ${registry}. Run: ${commands.shellEnv} (never change the global npm config).`,
  );
  check(
    'Dependencies installed',
    existsSync(join(ROOT, 'node_modules', '.modules.yaml')),
    'Run pnpm install --frozen-lockfile.',
  );

  group('Configuration');
  const envExists = existsSync(ENV_FILE);
  check('.env exists', envExists, `Run ${setupCommand} to create it from .env.example.`);
  if (envExists) {
    if (!isWindows) {
      check(
        '.env is private (mode 600)',
        (statSync(ENV_FILE).mode & 0o777) === 0o600,
        'Run: chmod 600 .env',
      );
    }
    check('APP_ENV is local', env.APP_ENV === 'local', 'Set APP_ENV=local in .env on a laptop.');
    const code = env.APP_ACCESS_CODE ?? '';
    check(
      'APP_ACCESS_CODE is 8–128 characters',
      code.length >= 8 && code.length <= 128 && !code.startsWith('<'),
      `Re-run ${setupCommand}, or fill it in .env.`,
    );
    check(
      'SESSION_SECRET is 32 bytes (base64)',
      Buffer.from(env.SESSION_SECRET ?? '', 'base64').length === 32,
      `Re-run ${setupCommand}, or fill it in .env.`,
    );
  }

  group('Database');
  const db = embeddedDb(env);
  if (db.wanted) {
    check(
      `Embedded PostgreSQL initialised ${dim(`(${db.dir.replace(ROOT, '.')})`)}`,
      db.initialised,
      `Run ${setupCommand}; it initialises the database.`,
    );
  } else {
    check('DATABASE_URL is set: using your own PostgreSQL', true, '');
  }
  const depsInstalled = existsSync(join(ROOT, 'backend', 'node_modules', 'tsx'));
  if (depsInstalled && (!db.wanted || db.initialised)) {
    const { migrateCommand, withDatabase } = await import('./with-db.mjs');
    const { status, output: report } = await withDatabase(env, (url) =>
      migrateCommand(env, url, ['--status']),
    );
    check(
      `Migrations ${dim(
        report
          .split('\n')
          .pop()
          .replace(/^migrations /, ''),
      )}`,
      status === 0,
      status === 2
        ? 'Run pnpm db:migrate.'
        : 'See SETUP-GUIDE §9 (drifted: pnpm db:reset locally).',
      status === 2 ? 'warn' : 'fail',
    );
  }

  group('Ports');
  const ports = [
    [Number(env.PORT || 3000), 'server'],
    [5173, 'web'],
    ...(db.wanted ? [[db.port, 'embedded PostgreSQL']] : []),
  ];
  for (const [port, name] of ports) {
    check(
      `${port} free ${dim(`(${name})`)}`,
      await portFree(port),
      `Something already listens on ${port}: a running ${commands.dev}, or another service.`,
      'warn',
    );
  }

  let failed = 0;
  let warned = 0;
  for (const { title, results } of groups) {
    console.log(`  ${bold(title)}`);
    for (const { name, passed, fix, level } of results) {
      if (passed) {
        console.log(`    ${green(symbols.ok)} ${name}`);
        continue;
      }
      if (level === 'warn') warned += 1;
      else failed += 1;
      const mark = level === 'warn' ? yellow(symbols.warn) : red(symbols.fail);
      console.log(`    ${mark} ${level === 'warn' ? yellow(name) : red(name)}`);
      hint(`  ${fix}`);
    }
  }
  const summary = failed
    ? red(bold(`${symbols.fail} ${failed} check(s) failed`))
    : green(bold(`${symbols.ok} All required checks passed`));
  console.log(`\n  ${summary}${warned ? yellow(`  ·  ${warned} warning(s)`) : ''}`);
  return failed === 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  banner('Doctor', 'Checks this machine and prints a fix for every problem.');
  console.log();
  process.exitCode = (await runDoctor()) ? 0 : 1;
  console.log();
}
