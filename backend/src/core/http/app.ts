import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Db, MigratorOptions } from '@systemcraft/db';
import { API_BODY_LIMIT_BYTES } from '@systemcraft/domain';
import { SESSION_COOKIE, registerAccess, registerModules } from '../../modules/index.js';
import type { BuildInfo } from '../build-info.js';
import type { EngineApi } from '../compute/engine.js';
import type { ComputePool } from '../compute/pool.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { AppConfig } from '../config/env.js';
import type { ModuleContext } from '../context.js';
import { newId, newRequestId } from '../ids.js';
import { createLifecycle, type Lifecycle } from '../lifecycle/shutdown.js';
import { loggerOptions } from '../log.js';
import { registerSecurityHeaders } from '../security/headers.js';
import {
  LoginFailureLimiter,
  aiJobLimiter,
  registerGeneralRateLimit,
} from '../security/rate-limit.js';
import { registerErrorHandling, validatorCompiler } from './errors.js';
import { healthRoutes } from './health.js';
import { metaRoutes } from './meta.js';
import { registerStatic, spaFallback } from './static.js';

// Module 01 §2.3 request pipeline: request ID and trace ID → access → rate limit → body limit → Zod validation →
// handler → error mapper → one log line per request. Hooks are added before any route plugin, so every route inherits
// them. Modules are registered only through backend/src/modules/index.ts.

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
  /** Read by /readyz; main.ts marks it stopping on SIGTERM (PLT-11). */
  lifecycle?: Lifecycle;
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
  const lifecycle = deps.lifecycle ?? createLifecycle();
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
    // Idle keep-alive connections close at once on shutdown; in-flight requests finish (PLT-11).
    forceCloseConnections: 'idle',
    // One structured line per request comes from the onResponse hook below instead of Fastify's pair.
    logController: new LogController({ requestIdLogLabel: 'reqId', disableRequestLogging: true }),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // JSON bodies only (CONTRACTS §5): any other content type is 415 from Fastify, mapped to 400 E_BAD_REQUEST (§4).
  app.removeContentTypeParser('text/plain');

  // PLT-11: once stopping, every response ends its connection, so keep-alive clients (Caddy, browsers) let the
  // in-flight requests drain and app.close() finish instead of holding idle sockets until the keep-alive timeout.
  app.addHook('onSend', async (_request, reply, payload) => {
    if (lifecycle.stopping) {
      reply.header('connection', 'close');
    }
    return payload;
  });

  // 1. Request ID and trace ID.
  app.decorateRequest('traceId', '');
  app.addHook('onRequest', async (request, reply) => {
    request.traceId = newId('trace');
    reply.header('x-request-id', request.id);
  });
  // 2. Access, 3. rate limits. The body limit (4) and Zod validation (5) run inside Fastify.
  await registerAccess(app, config, now);
  await registerGeneralRateLimit(app, { maxPerMinute: config.rateLimits.apiPerMin });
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

  await app.register(healthRoutes, {
    config,
    db: deps.db,
    migrations: deps.migrations,
    lifecycle,
  });
  await app.register(metaRoutes, { config, bundles: deps.bundles, build: deps.build });
  const ctx: ModuleContext = {
    config,
    deps: { db: deps.db, bundles: deps.bundles, engine: deps.engine, compute: deps.compute },
    now,
    loginLimiter: deps.loginLimiter ?? new LoginFailureLimiter(config.rateLimits.loginFailures),
    aiJobLimiter: aiJobLimiter(config.rateLimits.aiJobs),
  };
  await registerModules(app, ctx);

  if (deps.webDist !== null) {
    await registerStatic(app, deps.webDist);
  }
  return app;
}
