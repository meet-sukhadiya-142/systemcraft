import type { FastifyBaseLogger } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { migrationStatus, type Db, type MigratorOptions } from '@systemcraft/db';
import { HealthResponse, ReadyResponse } from '@systemcraft/domain';
import type { AppConfig } from '../config/env.js';
import type { Lifecycle } from '../lifecycle/shutdown.js';

// CONTRACTS §5.2: liveness, and readiness with every failing check named (503). Readiness never depends on the AI
// gateway: model discovery failing leaves the server ready with routesVerified false (module 01 §2.5).

export type HealthRouteOptions = {
  config: AppConfig;
  db: Db;
  migrations: MigratorOptions;
  lifecycle: Lifecycle;
};

type Checks = ReadyResponse['checks'];

async function readiness(options: HealthRouteOptions, log: FastifyBaseLogger): Promise<Checks> {
  const client = options.db.$client;
  const crest = options.config.appEnv === 'crest';
  // Bundles are verified before the server listens; the job runner (pg-boss) arrives with module 08.
  const checks: Checks = {
    db: 'ok',
    migrations: 'ok',
    bundles: 'ok',
    jobRunner: 'ok',
    ledgerOpening: 'ok',
  };
  if (options.lifecycle.stopping) {
    checks.shutdown = 'shutting down';
  }
  try {
    await client.query('SELECT 1');
  } catch (error) {
    log.warn({ err: error }, 'readiness: database unreachable');
    return {
      ...checks,
      db: 'database unreachable',
      migrations: 'unknown (database unreachable)',
      ledgerOpening: crest ? 'unknown (database unreachable)' : 'ok',
    };
  }
  try {
    const status = await migrationStatus(client, options.migrations);
    if (status.drifted.length > 0) {
      log.warn({ drifted: status.drifted }, 'readiness: migrations drifted');
      checks.migrations = 'migrations drifted';
    } else if (status.pending > 0) {
      checks.migrations = 'migrations pending';
    }
  } catch (error) {
    log.warn({ err: error }, 'readiness: migration status unavailable');
    checks.migrations = 'migration status unavailable';
  }
  if (crest) {
    try {
      const opening = await client.query(
        "SELECT 1 FROM budget_ledger WHERE tag = 'opening' LIMIT 1",
      );
      if (opening.rowCount === 0) {
        checks.ledgerOpening = 'T1 opening balance not recorded';
      }
    } catch (error) {
      log.warn({ err: error }, 'readiness: ledger unavailable');
      checks.ledgerOpening = 'ledger unavailable';
    }
  }
  return checks;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthRouteOptions> = async (app, options) => {
  app.get(
    '/healthz',
    {
      config: { public: true },
      schema: {
        tags: ['health'],
        summary: 'Liveness',
        security: [],
        response: { 200: HealthResponse },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  app.get(
    '/readyz',
    {
      config: { public: true },
      schema: {
        tags: ['health'],
        summary: 'Readiness, naming every failing check',
        security: [],
        response: { 200: ReadyResponse, 503: ReadyResponse },
      },
    },
    async (request, reply) => {
      const checks = await readiness(options, request.log);
      const ready = Object.values(checks).every((check) => check === 'ok');
      return reply.code(ready ? 200 : 503).send({ status: ready ? 'ready' : 'not_ready', checks });
    },
  );
};
