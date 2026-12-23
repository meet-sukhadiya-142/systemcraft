import { randomBytes } from 'node:crypto';
import { createDb, type DbHandle, runMigrations, type Tx, withSystem } from '@systemcraft/db';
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
    jobs?: Parameters<typeof buildApp>[0]['jobs'];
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
    jobs: options.jobs,
  });
  return { app, lifecycle };
}

/**
 * An app on a fresh, migrated test database (needs `testDatabaseUrl()`; wrap suites in
 * `describe.skipIf(!testDatabaseUrl())`). `close()` stops the app and drops the database.
 *
 * The database is owned by a non-superuser test role, and the migrations and the app run as that role, as
 * the app role does on the VM: row-level security applies (module 06 IAM-06), so a route that forgets its
 * tenant transaction fails here. Tests read rows through `asSystem`.
 */
export async function dbTestApp(options: Parameters<typeof testApp>[0] = {}) {
  const testDb = await withTestDb(undefined, { appRole: true });
  await runMigrations(testDb.url, paths.migrations, { role: testDb.role });
  const db = createDb(testDb.url, { max: 6, role: testDb.role });
  const { app, lifecycle } = await testApp({ ...options, db });
  return {
    app,
    lifecycle,
    db,
    url: testDb.url,
    role: testDb.role,
    /** Reads or writes test fixtures past row-level security (system mode). */
    asSystem: <T>(fn: (tx: Tx) => Promise<T>) => withSystem(db.db, fn),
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
  account: Partial<{
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    invitationToken: string;
    accessCode: string;
  }> = {},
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
