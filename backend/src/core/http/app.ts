import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { migrationStatus } from '@systemcraft/db';
import { createSettings, registerModules } from '#modules/index.js';
import { paths } from '../config/paths.js';
import { newId } from '../ids.js';
import { registerSecurityHeaders } from '../security/headers.js';
import { registerOriginCheck } from '../security/origin.js';
import {
  createAiJobLimiter,
  createLoginLimiter,
  registerApiRateLimit,
} from '../security/rate-limit.js';
import type { ModuleContext } from './context.js';
import { registerErrorHandler } from './errors.js';
import { healthRoutes } from './health.js';
import { metaRoutes } from './meta.js';
import { registerOpenApi } from './openapi.js';
import { simulatedAiStatus, type AiStatus } from '../llm/discovery.js';
import { createReadiness } from './readiness.js';
import { registerWebApp } from './static.js';

export const BODY_LIMIT = 1_048_576;

/** REPO §9: never log credentials or user/AI content. */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.accessCode',
  '*.apiKey',
  '*.LLM_API_KEY',
  '*.LLM_API_KEY_DEMO',
  '*.LLM_BASE_URL',
  '*.SESSION_SECRET',
  '*.PROVIDER_KEYS_KEK',
  '*.CREST_GATEWAY_URL',
  '*.DATABASE_URL',
  '*.password',
  '*.token',
  '*.invitationToken',
  '*.messages',
  '*.prompt',
  '*.rawResponse',
  '*.requirement',
  '*.question',
];

export type AppDeps = Omit<ModuleContext, 'readiness' | 'limiters' | 'ai' | 'settings' | 'jobs'> & {
  /** Default: unverified when live, null when simulated. */
  ai?: AiStatus;
  /** Module 08: the job runner and pipelines. Default: no runner, no pipelines. */
  jobs?: ModuleContext['jobs'];
  migrationsFolder?: string;
  webDist?: string;
  logger?: boolean;
  /** Where log lines go (default stdout); tests capture them. */
  logStream?: { write: (line: string) => void };
};

/** Builds the Fastify instance in request-pipeline order (Platform §2.3). Does not listen. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { env, db } = deps;
  const app = Fastify({
    logger:
      deps.logger === false
        ? false
        : {
            level: env.logLevel,
            redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
            ...(deps.logStream ? { stream: deps.logStream } : {}),
          },
    genReqId: () => newId('req'),
    requestIdHeader: false,
    bodyLimit: BODY_LIMIT,
    trustProxy: env.trustProxy,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // Only JSON bodies are accepted; any other content type is 400 E_BAD_REQUEST.
  app.removeContentTypeParser('text/plain');
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
  // During shutdown, keep-alive sockets would hold app.close() open until they time out.
  app.addHook('onSend', async (_request, reply) => {
    if (deps.lifecycle.stopping) reply.header('connection', 'close');
  });
  registerErrorHandler(app);
  registerSecurityHeaders(app);
  await registerOpenApi(app);

  const readiness = createReadiness();
  const migrationsFolder = deps.migrationsFolder ?? paths.migrations;
  readiness.register('db', async () => {
    if (!db) return 'unreachable';
    try {
      await db.pool.query('SELECT 1');
      return 'ok';
    } catch {
      return 'unreachable';
    }
  });
  readiness.register('migrations', async () => {
    if (!db) return 'unknown';
    try {
      const status = await migrationStatus(db.pool, migrationsFolder);
      return status.state;
    } catch {
      return 'unknown';
    }
  });
  readiness.register('bundles', () => 'ok');

  const settings = createSettings({ env, db, log: () => app.log });
  const ctx: ModuleContext = {
    ...deps,
    settings,
    jobs: deps.jobs ?? { runner: false, pipelines: {} },
    ai:
      deps.ai ??
      (env.llm.transport === 'direct'
        ? {
            ...simulatedAiStatus,
            routesVerified: () => false,
            check: async () => ({
              ...(await simulatedAiStatus.check()),
              mode: 'live' as const,
              ok: false,
              routesVerified: false,
              efforts: [],
              reason: 'config',
              message: 'No AI provider is configured on this server.',
            }),
          }
        : simulatedAiStatus),
    readiness,
    limiters: { login: createLoginLimiter(env), aiJobs: createAiJobLimiter(env) },
  };

  await registerApiRateLimit(app, env);
  registerOriginCheck(app);
  await app.register(healthRoutes, { ctx });
  await app.register(metaRoutes, { ctx });
  await registerModules(app, ctx, settings);
  await registerWebApp(app, deps.webDist ?? paths.webDist);
  return app;
}
