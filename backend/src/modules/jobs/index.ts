import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import type { VersionService } from '#modules/editor/index.js';
import type { RunService } from '#modules/engine/index.js';
import type { Checks } from '#modules/knowledge/index.js';
import type { ProviderKeys } from '#modules/providers/index.js';
import { workspaceEvents } from '#modules/identity/index.js';
import type { ScenarioService, SearchService } from '#modules/scenarios/index.js';
import { createJobsCore, type JobsCore } from './core.js';
import { cancelWorkspaceJobs } from './proposals.js';
import { pgBossQueue } from './queue.js';
import { createReadModels } from './readmodels.js';
import { createRecordings } from './recordings.js';
import { jobRoutes } from './routes/jobs.js';
import { readRoutes } from './routes/readmodels.js';
import { recordingRoutes } from './routes/recordings.js';
import { createStreams } from './sse/stream.js';
import { createWorker, type Worker } from './worker.js';

export { traceIdOf } from './tracing/span.js';
export type { JobsCore, Worker };

const handles = new WeakMap<FastifyInstance, { core: JobsCore; worker: Worker | null }>();

/** The jobs module of a built app: tests drive the dispatcher and sweeper through it. */
export const jobsOf = (app: FastifyInstance) => handles.get(app);

/**
 * Jobs, events and tracing (module 08): the routes always; the runner (dispatcher, workers, sweeper and boot
 * reclaim) when ModuleContext.jobs.runner is set, which main.ts does for ROLE all and worker.
 */
export async function jobs(
  app: FastifyInstance,
  ctx: ModuleContext,
  services: {
    runs: RunService;
    versions: VersionService;
    checks: Checks;
    scenarios: ScenarioService;
    search: SearchService;
    keys: ProviderKeys;
  },
): Promise<{ core: JobsCore; worker: Worker | null }> {
  const core = createJobsCore(ctx, { ...services, log: () => app.log });
  const reads = createReadModels(core);
  const streams = createStreams(core);
  await app.register(jobRoutes, { core, reads, streams });
  await app.register(readRoutes, { core, reads });
  await app.register(recordingRoutes, { recordings: createRecordings(core) });

  // Open streams close first; buffered spans are flushed once the runner has stopped.
  ctx.lifecycle.onShutdown('sse', 'job-streams', () => streams.closeAll());
  app.addHook('onClose', async () => {
    streams.closeAll();
  });

  // ADM-04 (D-51): a deleted workspace's queued jobs are cancelled and its running ones stop.
  const onDeleted = ({ workspaceId }: { workspaceId: string }) => {
    void cancelWorkspaceJobs(core, workspaceId).catch((error: unknown) =>
      app.log.error(
        { err: error, workspaceId },
        'could not cancel the jobs of a deleted workspace',
      ),
    );
  };
  workspaceEvents.on('deleted', onDeleted);
  app.addHook('onClose', async () => {
    workspaceEvents.off('deleted', onDeleted);
  });

  let worker: Worker | null = null;
  if (ctx.jobs.runner && ctx.db) {
    const running = createWorker(core, pgBossQueue(ctx.db, { log: () => app.log }));
    worker = running;
    app.addHook('onReady', () => running.start());
    ctx.lifecycle.onShutdown('jobs', 'runner', () => running.stop());
    app.addHook('onClose', () => running.stop());
    ctx.readiness.register('jobRunner', () => (running.running() ? 'ok' : 'starting'));
  }
  // CONTRACTS §5.2: on T1 the app is not ready until the one opening entry exists (A§4.7, PLT-10 step 5).
  if (ctx.env.appEnv === 'crest' && ctx.db) {
    ctx.readiness.register('ledgerOpening', async () =>
      (await core.ledger.hasOpening(core.db)) ? 'ok' : 'missing',
    );
  }
  ctx.lifecycle.onShutdown('jobs', 'trace-spans', () => core.spans.close());
  app.addHook('onClose', () => core.spans.close());
  handles.set(app, { core, worker });
  return { core, worker };
}
