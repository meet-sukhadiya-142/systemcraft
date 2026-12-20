import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { API_BODY_LIMIT_BYTES } from '@systemcraft/domain';
import type { BuildInfo } from '../build-info.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { AppConfig } from '../config/env.js';
import type { ComputePool } from '../compute/pool.js';
import type { EngineApi } from '../compute/engine.js';
import type { Db } from '../db/client.js';
import type { MigratorOptions } from '../db/migrator.js';
import { newId, newRequestId } from '../ids.js';
import { loggerOptions } from '../logger.js';
import { SESSION_COOKIE, registerAccess } from '../security/access.js';
import { registerSecurityHeaders } from '../security/headers.js';
import { LoginFailureLimiter, registerGeneralRateLimit } from '../security/rate-limit.js';
import type { ServiceDeps } from '../services/deps.js';
import { registerErrorHandling, validatorCompiler } from './errors.js';
import { catalogRoutes } from './routes/catalog.js';
import { engineRoutes } from './routes/engine.js';
import { healthRoutes } from './routes/health.js';
import { projectRoutes } from './routes/projects.js';
import { sessionRoutes } from './routes/session.js';
import { versionRoutes } from './routes/versions.js';
import { registerStatic, spaFallback } from './static.js';

// DEV-4 §3.1: request ID and trace ID → access → rate limit → body limit → Zod validation → handler → error mapper →
// one log line per request. Hooks are added before any route plugin, so every route inherits them.

declare module 'fastify' {
  interface FastifyRequest {
    traceId: string;
  }
}

export const API_TITLE = 'SystemCraft API';
export const API_VERSION = '1.0.0';

export type AppDeps = {
  config: AppConfig;
  db: Db;
  bundles: VerifiedBundles;
  engine: EngineApi;
  compute: ComputePool;
  build: BuildInfo;
  migrations: MigratorOptions;
  /** The SPA build to serve; null when none is mounted (development and tests). */
  webDist: string | null;
  now?: () => number;
  loginLimiter?: LoginFailureLimiter;
  /** A logger to use instead of a new pino instance at the configured level; tests pass `false` for none. */
  logger?: FastifyBaseLogger | false;
};

const ENTITY_ID = /^(prj|ver|run|job)_/;

/** The project, version, run or job a request is about, for its log line. */
function entityIdsOf(params: unknown): Record<string, string> {
  if (typeof params !== 'object' || params === null) {
    return {};
  }
  const ids: Record<string, string> = {};
  for (const value of Object.values(params)) {
    const prefix = typeof value === 'string' ? ENTITY_ID.exec(value)?.[1] : undefined;
    if (prefix !== undefined && typeof value === 'string') {
      ids[`${prefix === 'prj' ? 'project' : prefix === 'ver' ? 'version' : prefix}Id`] = value;
    }
  }
  return ids;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const now = deps.now ?? Date.now;
  const logging =
    deps.logger === undefined
      ? { logger: loggerOptions(config.logLevel) }
      : deps.logger === false
        ? { logger: false }
        : { loggerInstance: deps.logger };
  const app = Fastify({
    ...logging,
    bodyLimit: API_BODY_LIMIT_BYTES,
    genReqId: newRequestId,
    requestIdHeader: false,
    trustProxy: config.trustProxy,
    // One structured line per request comes from the onResponse hook below instead of Fastify's pair.
    logController: new LogController({ requestIdLogLabel: 'reqId', disableRequestLogging: true }),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // JSON bodies only (CONTRACTS §5): any other content type is 415 from Fastify, mapped to 400 E_BAD_REQUEST (§4).
  app.removeContentTypeParser('text/plain');

  // 1. Request ID and trace ID.
  app.decorateRequest('traceId', '');
  app.addHook('onRequest', async (request, reply) => {
    request.traceId = newId('trace');
    reply.header('x-request-id', request.id);
  });
  // 2. Access, 3. rate limits. The body limit (4) and Zod validation (5) run inside Fastify.
  await registerAccess(app, config, now);
  await registerGeneralRateLimit(app);
  registerSecurityHeaders(app, { hsts: config.secureTransport });
  // 7. Error mapper, with the SPA shell for unknown non-/api pages when a web build is mounted.
  registerErrorHandling(app, deps.webDist === null ? null : spaFallback);
  // 8. One log line per request.
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        traceId: request.traceId,
        ...entityIdsOf(request.params),
        method: request.method,
        route: request.routeOptions.url,
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      'request completed',
    );
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: API_TITLE,
        version: API_VERSION,
        description:
          'Generated from the route schemas (pnpm openapi:gen). Contract: docs/implementation/CONTRACTS.md §5.',
      },
      components: {
        securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE } },
      },
      security: [{ session: [] }],
    },
    transform: jsonSchemaTransform,
  });
  if (config.apiDocs) {
    await app.register(swaggerUi, { routePrefix: '/docs', staticCSP: true });
  }

  const services: ServiceDeps = {
    db: deps.db,
    bundles: deps.bundles,
    engine: deps.engine,
    compute: deps.compute,
  };
  await app.register(sessionRoutes, {
    config,
    loginLimiter: deps.loginLimiter ?? new LoginFailureLimiter(),
    now,
  });
  await app.register(healthRoutes, {
    config,
    db: deps.db,
    bundles: deps.bundles,
    build: deps.build,
    migrations: deps.migrations,
  });
  await app.register(catalogRoutes, { bundles: deps.bundles });
  await app.register(projectRoutes, { deps: services });
  await app.register(versionRoutes, { deps: services });
  await app.register(engineRoutes, { deps: services });

  if (deps.webDist !== null) {
    await registerStatic(app, deps.webDist);
  }
  return app;
}
