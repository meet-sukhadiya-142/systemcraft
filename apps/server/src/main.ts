import { buildInfo } from './build-info.js';
import {
  readManifest,
  repositoryBundleSource,
  verifyBundles,
  type VerifiedBundles,
} from './config/bundles.js';
import { ConfigError, loadConfig, type AppConfig } from './config/env.js';
import { PATHS } from './config/paths.js';
import { loadEngine } from './compute/engine.js';
import { createPiscinaPool, type WorkerData } from './compute/pool.js';
import { createDb, createPool } from './db/client.js';
import { buildApp } from './http/app.js';
import { hasWebBuild } from './http/static.js';
import { createLogger } from './logger.js';

// DEV-4 §3.8: configuration, bundles and the database are checked before anything listens; any violation exits 1.
// `--check-config` stops after the configuration and bundle checks (cutover step 3 and the image smoke test).
// The server never migrates on start: `node dist/db/migrate.js` is an explicit step [GD-19].

const log = createLogger();

async function verifiedBundles(): Promise<VerifiedBundles> {
  // The same source every compute worker verifies against this manifest (compute/worker.ts). Loading first reports
  // data that fails to load as such, even when the manifest is missing too.
  const loaded = await repositoryBundleSource.load();
  return verifyBundles(loaded, await readManifest(PATHS.manifest));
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
  const compute = createPiscinaPool({ filename: PATHS.worker, workerData });
  const release = async (): Promise<void> => {
    await compute.close();
    await pgPool.end();
  };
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
      logger: log,
    });
  } catch (error) {
    await release();
    throw error;
  }
  app.addHook('onClose', release);

  let closing = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (closing) {
      return;
    }
    closing = true;
    log.info({ signal }, 'shutting down');
    app.close().then(
      () => {
        process.exitCode = 0;
      },
      (error: unknown) => {
        log.error({ err: error }, 'shutdown failed');
        process.exitCode = 1;
      },
    );
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  await app.listen({ host: '0.0.0.0', port: config.port });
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
  const bundles = await verifiedBundles();
  log.info(
    { appEnv: config.appEnv, role: config.role, manifest: bundles.manifest },
    'configuration and bundles verified',
  );
  if (argv.includes('--check-config')) {
    return 0;
  }
  await serve(config, bundles);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) {
      process.exitCode = code;
    }
  },
  (error: unknown) => {
    log.fatal({ err: error }, 'startup failed');
    // Worker threads or sockets opened before the failure would otherwise keep the process alive.
    process.exit(1);
  },
);
