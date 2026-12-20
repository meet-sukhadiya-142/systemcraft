import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { AppConfig } from '../../src/config/env.js';
import type { VerifiedBundles } from '../../src/config/bundles.js';
import { loadEngine, type EngineModule } from '../../src/compute/engine.js';
import { createDb, createPool, type Db } from '../../src/db/client.js';
import type { MigratorOptions } from '../../src/db/migrator.js';
import { PATHS } from '../../src/config/paths.js';
import { buildApp } from '../../src/http/app.js';
import { SESSION_COOKIE } from '../../src/security/access.js';
import { LoginFailureLimiter } from '../../src/security/rate-limit.js';
import { fixtureBundles, repositoryBundles } from './bundles.js';
import { TEAM_CODE, testConfig } from './config.js';
import { engineDouble, InlineComputePool } from './engine.js';

export type TestApp = {
  app: FastifyInstance;
  compute: InlineComputePool;
  bundles: VerifiedBundles;
  engine: EngineModule;
  config: AppConfig;
  clock: { now: number };
};

export type TestAppOptions = {
  config?: Partial<AppConfig>;
  /** A migrated test database; without one, the pool points at an unreachable address and is never used. */
  db?: Db;
  migrations?: MigratorOptions;
  webDist?: string | null;
  /**
   * The labelled fixture bundles with the engine double instead of the repository bundles with E1's engine, for a
   * test that needs what the D1 data lacks (a family card, a selectable variant, a stored derivation).
   */
  fixtures?: boolean;
};

export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const config = testConfig(options.config);
  const { bundles, engine } =
    options.fixtures === true
      ? { bundles: fixtureBundles(), engine: engineDouble }
      : { bundles: await repositoryBundles(), engine: await loadEngine() };
  const compute = new InlineComputePool(engine, bundles.bundles);
  const clock = { now: Date.parse('2026-12-19T09:00:00Z') };
  const db = options.db ?? createDb(createPool(config.databaseUrl, { max: 1 }));
  const app = await buildApp({
    config,
    db,
    bundles,
    engine,
    compute,
    build: { sha: 'test', builtAt: '2026-12-19T09:00:00.000Z' },
    migrations: options.migrations ?? { migrationsFolder: PATHS.migrations },
    webDist: options.webDist ?? null,
    now: () => clock.now,
    loginLimiter: new LoginFailureLimiter(),
    logger: false,
  });
  if (options.db === undefined) {
    app.addHook('onClose', async () => {
      await db.$client.end();
    });
  }
  return { app, compute, bundles, engine, config, clock };
}

/** The session cookie from a successful login, still URL-encoded, ready for a `cookie` header. */
export function sessionCookieOf(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header === undefined ? [] : [header];
  const session = cookies.find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  if (session === undefined) {
    throw new Error(`no session cookie (status ${response.statusCode})`);
  }
  return session.split(';')[0] ?? '';
}

export async function login(app: FastifyInstance, code = TEAM_CODE): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { accessCode: code },
  });
  return sessionCookieOf(response);
}
