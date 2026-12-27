import {
  createAdvisorPipeline,
  createArchitectPipeline,
  createDraftPipeline,
  createReportPipeline,
  createReviewPipeline,
} from '@systemcraft/ai';
import { createDb } from '@systemcraft/db';
import { BundleError, loadPromptFiles, verifyBundles } from '#core/config/bundles.js';
import { ConfigError, providerConfig, readEnv } from '#core/config/env.js';
import { paths } from '#core/config/paths.js';
import { createComputePool } from '#core/compute/pool.js';
import { buildApp } from '#core/http/app.js';
import { loggableError } from '#core/http/errors.js';
import { createLifecycle } from '#core/lifecycle/shutdown.js';
import { createDiscovery } from '#core/llm/discovery.js';

// Read config → verify bundles → build the app → listen. `--check-config` stops after the checks.
const fail = (lines: string[]): never => {
  for (const line of lines) process.stderr.write(`[config] ${line}\n`);
  process.exit(1);
};

let env: ReturnType<typeof readEnv>;
let bundles: ReturnType<typeof verifyBundles>;
let prompts: ReturnType<typeof loadPromptFiles>;
try {
  env = readEnv();
  prompts = loadPromptFiles();
  bundles = verifyBundles(paths.bundlesManifest, undefined, undefined, prompts);
} catch (error) {
  if (error instanceof ConfigError) {
    fail(error.problems.map((p) => `${p.variable}: ${p.message} (rule ${p.rule})`));
  }
  if (error instanceof BundleError) fail([`${error.code}: ${error.message}`]);
  throw error;
}

if (process.argv.includes('--check-config')) {
  process.stdout.write(
    `config ok: APP_ENV=${env.appEnv} ROLE=${env.role} LLM_TRANSPORT=${env.llm.transport} ` +
      `LLM_PRESET=${env.llm.preset} ` +
      `bundles=verified catalog=${bundles.manifest.catalog} pricing=${bundles.manifest.pricingSnapshot} ` +
      `knowledge=${bundles.manifest.knowledge} (${bundles.knowledge.knowledge.cards.length} cards approved, ` +
      `${bundles.knowledge.excluded.length} awaiting review) ` +
      `prompts=${bundles.manifest.prompts}\n`,
  );
  process.exit(0);
}

const db = createDb(env.databaseUrl);
const compute = createComputePool(env.computeThreads);
const lifecycle = createLifecycle({ graceMs: env.shutdownGraceMs, log: () => app.log });
const provider = providerConfig(env.llm);
const discovery = provider
  ? createDiscovery(provider, { retryMs: env.llm.discoveryRetryMs, log: () => app.log })
  : undefined;
// ROLE all (the only role of the core release) runs the job runner in this process (module 08).
const app = await buildApp({
  env,
  db,
  bundles,
  lifecycle,
  compute,
  ai: discovery,
  jobs: {
    runner: env.role !== 'api',
    pipelines: {
      advise: createAdvisorPipeline(prompts),
      architect: createArchitectPipeline(prompts),
      draft: createDraftPipeline(prompts),
      report: createReportPipeline(prompts),
      review: createReviewPipeline(prompts),
    },
  },
});

// In-flight requests finish inside app.close(); SSE streams (module 08) close first via the `sse` phase.
lifecycle.onShutdown('http', 'fastify', () => app.close());
lifecycle.onShutdown('http', 'llm-discovery', () => discovery?.stop());
lifecycle.onShutdown('compute', 'piscina', () => compute.destroy());
lifecycle.onShutdown('database', 'pool', () => db.close());

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void lifecycle.shutdown(signal).then((code) => process.exit(code));
  });
}

try {
  await app.listen({ port: env.port, host: env.host });
  // The first calculation should not wait for a thread. A failure here shows up again when one is needed.
  compute
    .warm()
    .catch((error: unknown) =>
      app.log.warn({ error: loggableError(error) }, 'compute pool not warmed'),
    );
} catch (error) {
  app.log.error({ error: loggableError(error) }, 'failed to start');
  process.exit(1);
}
void discovery?.start();
