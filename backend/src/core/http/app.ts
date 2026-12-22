import Fastify, { type FastifyInstance } from 'fastify';
import { pingDatabase } from '@systemcraft/db';
import type { Env } from '../config/env.js';

/** The server skeleton: health checks only (CONTRACTS §5.2). PLT-05 adds the request pipeline. */
export function buildApp(env: Env): FastifyInstance {
  const app = Fastify({ logger: { level: env.logLevel } });

  app.get('/healthz', () => ({ status: 'ok' }));

  app.get('/readyz', async (_request, reply) => {
    const db = env.databaseUrl && (await pingDatabase(env.databaseUrl)) ? 'ok' : 'unreachable';
    const ready = db === 'ok';
    return reply
      .code(ready ? 200 : 503)
      .send({ status: ready ? 'ready' : 'not ready', checks: { db } });
  });

  return app;
}
