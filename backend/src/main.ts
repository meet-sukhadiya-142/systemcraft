import { existsSync } from 'node:fs';
import { createDb, createPool } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import { buildInfo } from './core/build-info.js';
import { loadEngine } from './core/compute/engine.js';
import { createPiscinaPool, type WorkerData } from './core/compute/pool.js';
import {
  readManifest,
  repositoryBundleSource,
  verifyBundles,
  type VerifiedBundles,
} from './core/config/bundles.js';
import { ConfigError, loadConfig, type AppConfig } from './core/config/env.js';
import { PATHS } from './core/config/paths.js';
import { buildApp } from './core/http/app.js';
import { hasWebBuild } from './core/http/static.js';
import { createLifecycle, createShutdown } from './core/lifecycle/shutdown.js';
import { createLogger } from './core/log.js';

// Module 01 §2.5: configuration, bundles and the database are checked before anything listens; any violation exits 1
// and names the rule, never a value. `--check-config` stops after the configuration and bundle checks (cutover step 3
// and the image smoke test). The server never migrates on start: `node dist/core/migrate.js` is an explicit step.

const log = createLogger();

async function verifiedBundles(): Promise<VerifiedBundles> {
  // The same source every compute worker verifies against this manifest (core/compute/worker.ts).
  const loaded = await repositoryBundleSource.load();
  return verifyBundles(loaded, await readManifest(PATHS.manifest));
}

/** Each routed model's spending bound source (module 09 reads them from ai/llm/config/rates.json). */
function routedModels(
  config: AppConfig,
): { profile: string; slot: string; model: string; bound: string }[] {
  if (config.llm.transport !== 'direct') {
    return [];
  }
  return Object.entries(config.llm.modelRoutes).flatMap(([profile, route]) =>
    (['primary', 'fallback'] as const).flatMap((slot) => {
      const model = route?.[slot];
      // No rates card exists until module 09 (LLM-05), so no model has a confirmed bound yet.
      return typeof model === 'string' ? [{ profile, slot, model, bound: 'none' }] : [];
    }),
  );
}

/** 127.0.0.1 for a laptop run, so the dev API is not exposed to the network; every interface inside a container. */
function listenHost(config: AppConfig): string {
  const inContainer = existsSync('/.dockerenv') || existsSync('/run/.containerenv');
  return config.appEnv === 'local' && !inContainer ? '127.0.0.1' : '0.0.0.0';
}

async function serve(config: AppConfig, bundles: VerifiedBundles): Promise<void> {
  const engine = await loadEngine();
  const pgPool = createPool(config.databaseUrl);
  try {
    await pgPool.query('SELECT 1');
  } catch (error) {
    await pgPool.end();
    throw new Error('DATABASE_URL is not reachable', { cause: error });
  }
  const workerData: WorkerData = { manifest: bundles.manifest };
  const compute = createPiscinaPool({
    filename: PATHS.worker,
    workerData,
    maxThreads: config.computeThreads,
  });
  const lifecycle = createLifecycle();
  let app: Awaited<ReturnType<typeof buildApp>>;
  try {
    app = await buildApp({
      config,
      db: createDb(pgPool),
      bundles,
      engine,
      compute,
      build: buildInfo(new Date()),
      migrations: { migrationsFolder: PATHS.migrations },
      webDist: hasWebBuild(PATHS.webDist) ? PATHS.webDist : null,
      lifecycle,
      logger: log,
    });
  } catch (error) {
    await compute.close();
    await pgPool.end();
    throw error;
  }

  const shutdown = createShutdown({
    lifecycle,
    graceMs: config.shutdownGraceMs,
    log,
    exit: (code) => process.exit(code),
    steps: [
      // In-flight requests finish; module 08's event streams close in their preClose hook.
      { name: 'close HTTP server and finish in-flight requests', run: () => app.close() },
      // Module 08 adds: { name: 'stop claiming jobs', run: () => runner.stop() }.
      { name: 'drain the compute pool', run: () => compute.close() },
      { name: 'close the database pool', run: () => pgPool.end() },
    ],
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => void shutdown(signal));
  }
  await app.listen({ host: listenHost(config), port: config.port });
}

async function main(argv: readonly string[]): Promise<number> {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      log.fatal({ violations: error.violations }, 'configuration rejected');
      return 1;
    }
    throw error;
  }
  log.level = config.logLevel;
  let bundles: VerifiedBundles;
  try {
    bundles = await verifiedBundles();
  } catch (error) {
    if (error instanceof AppError) {
      log.fatal({ code: error.code, details: error.details }, error.message);
      return 1;
    }
    throw error;
  }
  log.info(
    { appEnv: config.appEnv, role: config.role, aiMode: config.aiMode, manifest: bundles.manifest },
    'configuration and bundles verified',
  );
  if (argv.includes('--check-config')) {
    for (const route of routedModels(config)) {
      log.info(route, 'routed model bound source');
    }
    return 0;
  }
  await serve(config, bundles);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) {
      process.exit(code);
    }
  },
  (error: unknown) => {
    log.fatal({ err: error }, 'startup failed');
    // Worker threads or sockets opened before the failure would otherwise keep the process alive.
    process.exit(1);
  },
);
