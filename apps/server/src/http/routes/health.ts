import type { FastifyBaseLogger } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { HealthResponse, MetaResponse, ReadyResponse } from '@systemcraft/domain';
import type { BuildInfo } from '../../build-info.js';
import type { VerifiedBundles } from '../../config/bundles.js';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { migrationStatus, type MigratorOptions } from '../../db/migrator.js';
import { errorResponses } from './shared.js';

// CONTRACTS §5.2: liveness, readiness with every failing check named (503), and public build metadata that never
// carries gateway URLs, keys, CA paths or model routes.

export type HealthRouteOptions = {
  config: AppConfig;
  db: Db;
  bundles: VerifiedBundles;
  build: BuildInfo;
  migrations: MigratorOptions;
};

type Checks = ReadyResponse['checks'];

async function readiness(options: HealthRouteOptions, log: FastifyBaseLogger): Promise<Checks> {
  const client = options.db.$client;
  const crest = options.config.appEnv === 'crest';
  // Bundles are verified before the server listens, and the job runner (pg-boss) arrives with E4-D3.
  const checks: Checks = {
    db: 'ok',
    migrations: 'ok',
    bundles: 'ok',
    jobRunner: 'ok',
    ledgerOpening: 'ok',
  };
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

export function metaOf(
  options: Pick<HealthRouteOptions, 'config' | 'bundles' | 'build'>,
): MetaResponse {
  const { config, bundles, build } = options;
  const { catalog, pricing, assumptions } = bundles.bundles;
  return {
    appEnv: config.appEnv,
    role: config.role,
    aiMode: config.aiMode,
    reviewAutoRun: config.reviewAutoRun,
    // Live mode reports true only after model discovery, which arrives with the AI gateway work.
    routesVerified: config.aiMode === 'live' ? false : null,
    build: { sha: build.sha, builtAt: build.builtAt },
    versions: {
      engine: bundles.engineVersion,
      catalog: catalog.version,
      pricingSnapshot: pricing.snapshotId,
      assumptions: assumptions.version,
      knowledge: bundles.knowledge.version,
      prompts: bundles.prompts.version,
    },
    digests: {
      catalog: catalog.digest,
      pricing: pricing.digest,
      assumptions: assumptions.digest,
      knowledge: bundles.knowledge.subset.digest,
    },
  };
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

  app.get(
    '/api/meta',
    {
      config: { public: true },
      schema: {
        tags: ['meta'],
        summary: 'Environment, build and bundle versions',
        security: [],
        response: { 200: MetaResponse, ...errorResponses },
      },
    },
    async () => metaOf(options),
  );
};
