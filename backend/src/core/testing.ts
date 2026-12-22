import type { DbHandle } from '@systemcraft/db';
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
  } = {},
): Promise<{ app: FastifyInstance; lifecycle: Lifecycle }> {
  const lifecycle = createLifecycle({ graceMs: 1000, log: () => app.log });
  const app = await buildApp({
    env: options.env ?? testEnv(),
    db: options.db ?? null,
    bundles: verifyBundles(paths.bundlesManifest),
    lifecycle,
    compute: null,
    webDist: options.webDist ?? '/nonexistent',
    migrationsFolder: options.migrationsFolder,
    ai: options.ai,
  });
  return { app, lifecycle };
}

/** Signs in and returns the cookie header for later requests. */
export async function signIn(app: FastifyInstance, accessCode = TEST_ACCESS_CODE): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { accessCode },
  });
  if (response.statusCode !== 204) throw new Error(`sign-in failed: ${response.statusCode}`);
  const cookie = response.cookies.find((c) => c.name === 'sc_session');
  return `sc_session=${cookie!.value}`;
}
