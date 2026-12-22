import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';

const env = { appEnv: 'local', port: 0, host: 'localhost', logLevel: 'error' as const };

describe('health routes', () => {
  it('reports alive on /healthz', async () => {
    const app = buildApp({ ...env, databaseUrl: undefined });
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('reports not ready on /readyz without a reachable database', async () => {
    const app = buildApp({ ...env, databaseUrl: 'postgres://nobody:none@127.0.0.1:1/none' });
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not ready', checks: { db: 'unreachable' } });
  });
});
