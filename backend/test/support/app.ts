import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { AppConfig } from '../../src/core/config/env.js';
import type { VerifiedBundles } from '../../src/core/config/bundles.js';
import { loadEngine, type EngineModule } from '../../src/core/compute/engine.js';
import { createDb, createPool, type Db } from '@systemcraft/db';
import type { MigratorOptions } from '@systemcraft/db';
import { PATHS } from '../../src/core/config/paths.js';
import { buildApp } from '../../src/core/http/app.js';
import type { Lifecycle } from '../../src/core/lifecycle/shutdown.js';
import { SESSION_COOKIE } from '../../src/modules/identity/access.js';
import { LoginFailureLimiter } from '../../src/core/security/rate-limit.js';
import { labelledTestBundles, repositoryBundles } from './bundles.js';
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
   * The labelled test bundles instead of the repository (stub) bundles, for a test that needs what the stub data
   * lacks (a family card, a selectable variant, a derivation citing a capacity entry). Uses the engine double.
   */
  fixtures?: boolean;
  /**
   * Module 01's engine stand-in (core/compute/fixture-engine.ts: only the I1 sample has a result) instead of the
   * engine double, for the I1 acceptance checks and the `pending` + E_UNAVAILABLE path.
   */
  standIn?: boolean;
  /** The lifecycle /readyz reads; tests mark it stopping to see `shutting down` (PLT-11). */
  lifecycle?: Lifecycle;
};

export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const config = testConfig(options.config);
  const bundles = options.fixtures === true ? labelledTestBundles() : await repositoryBundles();
  const engine = options.standIn === true ? await loadEngine() : engineDouble;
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
    ...(options.lifecycle === undefined ? {} : { lifecycle: options.lifecycle }),
    now: () => clock.now,
    loginLimiter: new LoginFailureLimiter(config.rateLimits.loginFailures),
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
