import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootCertificates, connect as tlsConnect } from 'node:tls';
import { pendingMigrations } from '@systemcraft/db';
import {
  embeddedConfig,
  ensureDatabase,
  embeddedDatabaseUrl,
  ENV_FILE,
  isRunning,
  localEnv,
  portIsFree,
  REPO_ROOT,
  SetupError,
} from '@systemcraft/setup';

// `pnpm run doctor` (PLT-13, PLT-FR-22; a bare `pnpm doctor` runs pnpm's own built-in command instead): checks the machine and prints a fix for every failure: Node and pnpm versions, the
// npm registry, TLS to the registry (corporate certificate), free ports, the database and its migrations, the
// environment (`--check-config`) and, when live AI is configured, the free `GET /v1/models` connection check. It exits
// non-zero on any failure, so CI and the setup can use it. It never prints a secret, a URL from .env or a key.

const REGISTRY = 'https://registry.npmjs.org/';
const WINDOWS = process.platform === 'win32';
type Check = { name: string; run: () => Promise<string> };

class Failed extends Error {
  constructor(
    message: string,
    readonly fix: string,
  ) {
    super(message);
  }
}

function capture(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): { code: number; out: string } {
  const result = WINDOWS
    ? spawnSync([command, ...args].join(' '), {
        shell: true,
        encoding: 'utf8',
        env,
        windowsHide: true,
      })
    : spawnSync(command, args, { encoding: 'utf8', env });
  return { code: result.status ?? 1, out: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim() };
}

const activate = WINDOWS
  ? 'Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass; . .\\.toolchain\\env.ps1'
  : '. ./.toolchain/env.sh';
const setup = WINDOWS
  ? 'powershell -ExecutionPolicy Bypass -File .\\scripts\\setup.ps1'
  : './scripts/setup.sh';

async function httpOk(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

function probeTls(host: string, extraCa: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = tlsConnect(
      {
        host,
        port: 443,
        servername: host,
        timeout: 10_000,
        ...(extraCa.length > 0 ? { ca: [...rootCertificates, ...extraCa] } : {}),
      },
      () => {
        resolve(socket.authorized ? null : String(socket.authorizationError));
        socket.end();
      },
    );
    socket.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
    socket.on('timeout', () => {
      socket.destroy();
      resolve('TIMEOUT');
    });
  });
}

function extraCaFrom(paths: string | undefined): string[] {
  return (paths ?? '')
    .split(',')
    .map((path) => path.trim())
    .filter((path) => path !== '')
    .map((path) => readFileSync(path, 'utf8'));
}

const env = localEnv();

const checks: Check[] = [
  {
    name: 'Node',
    run: async () => {
      const wanted = readFileSync(join(REPO_ROOT, '.nvmrc'), 'utf8').trim();
      if (process.versions.node.split('.')[0] !== wanted) {
        throw new Failed(
          `Node ${process.versions.node}, the project pins ${wanted}`,
          `${setup}, then ${activate}`,
        );
      }
      return `Node ${process.versions.node}`;
    },
  },
  {
    name: 'pnpm',
    run: async () => {
      const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
        packageManager?: string;
      };
      const wanted = (pkg.packageManager ?? '').replace(/^pnpm@/, '');
      const actual = capture('pnpm', ['--version']).out;
      if (actual !== wanted) {
        throw new Failed(
          `pnpm ${actual || 'missing'}, the project pins ${wanted}`,
          `${setup}, then ${activate}`,
        );
      }
      return `pnpm ${actual}`;
    },
  },
  {
    name: 'npm registry',
    run: async () => {
      const npm = capture('npm', ['config', 'get', 'registry']).out;
      const pnpm = capture('pnpm', ['config', 'get', 'registry']).out;
      if (npm !== REGISTRY || pnpm !== REGISTRY) {
        throw new Failed(
          'npm or pnpm points at another registry (not shown)',
          `${activate} (it sets a project-only npmrc with ${REGISTRY}); never change the global config`,
        );
      }
      return `npm and pnpm use ${REGISTRY}`;
    },
  },
  {
    name: 'TLS to the registry',
    run: async () => {
      const extra = extraCaFrom(process.env['NODE_EXTRA_CA_CERTS']);
      const problem = await probeTls('registry.npmjs.org', extra);
      if (problem !== null) {
        throw new Failed(
          `TLS to registry.npmjs.org fails (${problem})`,
          `${setup} exports a corporate root to .toolchain/certs/corporate-root.pem; never disable TLS checks`,
        );
      }
      return extra.length > 0
        ? 'trusted with the corporate root'
        : "trusted with Node's default roots";
    },
  },
  {
    name: 'Ports',
    run: async () => {
      const notes: string[] = [];
      for (const [port, label, probe] of [
        [3000, 'API', 'http://127.0.0.1:3000/healthz'],
        [5173, 'web app', 'http://127.0.0.1:5173/'],
      ] as const) {
        if (await portIsFree(port)) {
          notes.push(`${port} free`);
          continue;
        }
        const body = await httpOk(probe);
        if (body !== null && (body.includes('"ok"') || body.includes('SystemCraft'))) {
          notes.push(`${port} in use by SystemCraft (pnpm dev is running)`);
          continue;
        }
        throw new Failed(
          `Port ${port} (${label}) is used by another program`,
          `Stop that program, then run pnpm dev`,
        );
      }
      return notes.join(', ');
    },
  },
  {
    name: '.env',
    run: async () => {
      if (!existsSync(ENV_FILE)) {
        throw new Failed('.env is missing', setup);
      }
      return `APP_ENV=${env['APP_ENV'] ?? 'unset'}, LLM_TRANSPORT=${env['LLM_TRANSPORT'] ?? 'fixture'}`;
    },
  },
  {
    name: 'Database and migrations',
    run: async () => {
      let session;
      try {
        session = await ensureDatabase(env, { initialise: false });
      } catch (error) {
        if (error instanceof SetupError) {
          throw new Failed(error.message, error.fix);
        }
        throw error;
      }
      try {
        const status = await pendingMigrations({ databaseUrl: session.databaseUrl });
        if (status.drifted.length > 0) {
          throw new Failed(
            `migrations drifted: ${status.drifted.join('; ')}`,
            'Restore the committed migration files (an applied migration is never edited); locally, pnpm db:reset',
          );
        }
        if (status.pending > 0) {
          throw new Failed(`${status.pending} migration(s) pending`, 'pnpm db:migrate');
        }
        const where = session.source === 'external' ? 'DATABASE_URL' : 'embedded PostgreSQL 16';
        return `${where} reachable, ${status.total} migration(s) applied`;
      } catch (error) {
        if (error instanceof Failed) {
          throw error;
        }
        throw new Failed(
          `cannot query the database (${error instanceof Error ? error.message : String(error)})`,
          session.source === 'external'
            ? 'Check DATABASE_URL and that PostgreSQL 16 runs (pnpm db:up for Docker)'
            : 'pnpm db:reset recreates the local database (deletes local data)',
        );
      } finally {
        await session.release();
      }
    },
  },
  {
    name: 'Environment (--check-config)',
    run: async () => {
      // The server needs DATABASE_URL; with the embedded database, give it the URL `pnpm dev` would use.
      const childEnv: NodeJS.ProcessEnv = { ...process.env, LOG_LEVEL: 'error' };
      if ((env['DATABASE_URL'] ?? '') === '' && (env['APP_ENV'] ?? 'local') === 'local') {
        childEnv['DATABASE_URL'] = embeddedDatabaseUrl(embeddedConfig(env));
      }
      const result = capture(
        'pnpm',
        ['--silent', '--filter', '@systemcraft/server', 'check-config'],
        childEnv,
      );
      if (result.code !== 0) {
        const violations = [...result.out.matchAll(/"violations":\[(.*?)\]/g)]
          .map((match) => match[1])
          .join('; ');
        throw new Failed(
          `the server refuses this environment${violations === '' ? '' : `: ${violations}`}`,
          'Fix the named variables in .env (values are never printed); see docs/SETUP-GUIDE.md',
        );
      }
      return `valid (${env['LLM_TRANSPORT'] === 'direct' ? 'live AI with your own key' : 'simulated AI'})`;
    },
  },
  {
    name: 'AI provider (GET /v1/models)',
    run: async () => {
      if (env['LLM_TRANSPORT'] !== 'direct') {
        return 'not configured (simulated AI): nothing to check';
      }
      const base = env['LLM_BASE_URL'] ?? '';
      const timeoutSec = Number(env['LLM_CHECK_TIMEOUT_SEC'] ?? '10');
      const extra = extraCaFrom(env['LLM_CA_BUNDLE']);
      const host = URL.parse(base)?.hostname ?? '';
      const tlsProblem = host === '' ? 'no host' : await probeTls(host, extra);
      if (tlsProblem !== null) {
        throw new Failed(
          `TLS to the provider fails (${tlsProblem})`,
          'Check LLM_BASE_URL and LLM_CA_BUNDLE',
        );
      }
      // Node's fetch trusts NODE_EXTRA_CA_CERTS set at start; the TLS probe above already proved the trust chain.
      const response = await fetch(`${base}/v1/models`, {
        headers: { authorization: `Bearer ${env['LLM_API_KEY'] ?? ''}` },
        signal: AbortSignal.timeout(timeoutSec * 1_000),
      }).catch((error: unknown) => {
        throw new Failed(
          `the provider did not answer (${error instanceof Error ? error.message : String(error)})`,
          'Check the network, LLM_BASE_URL and LLM_CHECK_TIMEOUT_SEC',
        );
      });
      if (!response.ok) {
        throw new Failed(
          `GET /v1/models answered ${response.status}`,
          'Check LLM_API_KEY (your own key)',
        );
      }
      const listed = new Set(
        ((await response.json()) as { data?: { id: string }[] }).data?.map((m) => m.id),
      );
      const routes = JSON.parse(env['LLM_MODEL_ROUTES'] ?? '{}') as Record<
        string,
        { primary?: string | null; fallback?: string | null }
      >;
      const missing = Object.values(routes)
        .flatMap((route) => [route.primary, route.fallback])
        .filter((model): model is string => typeof model === 'string' && !listed.has(model));
      if (missing.length > 0) {
        throw new Failed(
          `routed models not offered by the provider: ${[...new Set(missing)].join(', ')}`,
          'Fix LLM_MODEL_ROUTES',
        );
      }
      return 'the key lists every routed model (no tokens spent)';
    },
  },
];

async function main(): Promise<number> {
  let failures = 0;
  for (const check of checks) {
    try {
      const detail = await check.run();
      console.log(`✓ ${check.name}: ${detail}`);
    } catch (error) {
      failures += 1;
      if (error instanceof Failed) {
        console.log(`✗ ${check.name}: ${error.message}\n    fix: ${error.fix}`);
      } else {
        console.log(`✗ ${check.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if ((env['DATABASE_URL'] ?? '') === '' && (env['APP_ENV'] ?? 'local') === 'local') {
    try {
      if (await isRunning(embeddedConfig(env))) {
        console.log('· the embedded PostgreSQL is running (pnpm dev, or a command still open)');
      }
    } catch {
      // Already reported by the database check.
    }
  }
  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  return failures === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
