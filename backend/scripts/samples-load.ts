import { createDb, createPool } from '@systemcraft/db';
import { loadEngine } from '../src/core/compute/engine.js';
import { createPiscinaPool } from '../src/core/compute/pool.js';
import { readManifest, repositoryBundleSource, verifyBundles } from '../src/core/config/bundles.js';
import { PATHS } from '../src/core/config/paths.js';
import { createLogger } from '../src/core/log.js';
import { seedSampleProjects } from '../src/modules/editor/index.js';

// `pnpm samples:load` (PLT-13 setup step 5): seeds each available sample (I1 until ONB-02) as a read-only project in
// the `sample` scope, through the same validate → canonical run → store path as every save. Idempotent: an existing
// sample is left as it is. Reads only DATABASE_URL (from the root wrapper), never prints it, and prints each sample's
// project ID, which `GET /api/projects/:id` reads with any session.

const databaseUrl = process.env['DATABASE_URL'];
if (databaseUrl === undefined || databaseUrl === '') {
  console.error(
    'samples:load: DATABASE_URL is not set (run it as `pnpm samples:load` from the repository root)',
  );
  process.exit(1);
}
const log = createLogger('warn');
const bundles = verifyBundles(
  await repositoryBundleSource.load(),
  await readManifest(PATHS.manifest),
);
const pool = createPool(databaseUrl, { max: 2 });
const compute = createPiscinaPool({
  filename: PATHS.worker,
  workerData: { manifest: bundles.manifest },
  maxThreads: 2,
});
try {
  const engine = await loadEngine();
  const seeded = await seedSampleProjects({ db: createDb(pool), bundles, engine, compute }, log);
  for (const { sample, projectId, created, state } of seeded) {
    console.log(
      created
        ? `samples:load: ${sample} loaded as ${projectId} (${state})`
        : `samples:load: ${sample} already loaded as ${projectId}`,
    );
  }
} catch (error) {
  console.error(`samples:load: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await compute.close();
  await pool.end();
}
