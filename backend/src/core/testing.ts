import { randomBytes } from 'node:crypto';
import { createDb, type DbHandle, runMigrations } from '@systemcraft/db';
import { withTestDb } from '@systemcraft/db/testing';
import type { Me } from '@systemcraft/domain';
import type { ComputePool } from './compute/pool.js';
import type { FastifyInstance } from 'fastify';
import { verifyBundles } from './config/bundles.js';
import { type Env, readEnv } from './config/env.js';
import { paths } from './config/paths.js';
import { buildApp } from './http/app.js';
import { createLifecycle, type Lifecycle } from './lifecycle/shutdown.js';
import type { AiStatus } from './llm/discovery.js';

// Test helpers for app.inject() suites. Not imported by production code.

export const TEST_ACCESS_CODE = 'test-access-code';

export const testEnv = (overrides: NodeJS.ProcessEnv = {}): Env =>
  readEnv({
    APP_ENV: 'local',
    DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none',
    APP_ACCESS_CODE: TEST_ACCESS_CODE,
    SESSION_SECRET: Buffer.alloc(32, 7).toString('base64'),
    LOG_LEVEL: 'silent',
    ...overrides,
  });

export async function testApp(
  options: {
    env?: Env;
    db?: DbHandle | null;
    webDist?: string;
    migrationsFolder?: string;
    ai?: AiStatus;
    compute?: ComputePool | null;
    logStream?: { write: (line: string) => void };
  } = {},
): Promise<{ app: FastifyInstance; lifecycle: Lifecycle }> {
  const lifecycle = createLifecycle({ graceMs: 1000, log: () => app.log });
  const app = await buildApp({
    env: options.env ?? testEnv(),
    db: options.db ?? null,
    bundles: verifyBundles(paths.bundlesManifest),
    lifecycle,
    compute: options.compute ?? null,
    webDist: options.webDist ?? '/nonexistent',
    migrationsFolder: options.migrationsFolder,
    ai: options.ai,
    logStream: options.logStream,
  });
  return { app, lifecycle };
}

/**
 * An app on a fresh, migrated test database (needs `testDatabaseUrl()`; wrap suites in
 * `describe.skipIf(!testDatabaseUrl())`). `close()` stops the app and drops the database.
 */
export async function dbTestApp(options: Parameters<typeof testApp>[0] = {}) {
  const testDb = await withTestDb();
  await runMigrations(testDb.url, paths.migrations);
  const db = createDb(testDb.url, { max: 4 });
  const { app, lifecycle } = await testApp({ ...options, db });
  return {
    app,
    lifecycle,
    db,
    close: async () => {
      await app.close();
      await db.close();
      await testDb.drop();
    },
  };
}

export const TEST_PASSWORD = 'correct-horse-battery';

/** Creates an account and returns its cookie header and `Me`. The email is unique unless given. */
export async function signUp(
  app: FastifyInstance,
  account: Partial<{ firstName: string; lastName: string; email: string; password: string }> = {},
): Promise<{ cookie: string; me: Me; email: string }> {
  const email = account.email ?? `user-${randomBytes(4).toString('hex')}@example.com`;
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: { firstName: 'Test', lastName: 'User', password: TEST_PASSWORD, ...account, email },
  });
  if (response.statusCode !== 201) {
    throw new Error(`sign-up failed: ${response.statusCode} ${response.body}`);
  }
  const cookie = response.cookies.find((c) => c.name === 'sc_session');
  return { cookie: `sc_session=${cookie!.value}`, me: response.json<Me>(), email };
}
