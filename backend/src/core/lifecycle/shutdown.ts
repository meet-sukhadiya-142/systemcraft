import type { FastifyBaseLogger } from 'fastify';

// PLT-11 graceful shutdown, wired in main.ts for SIGTERM and SIGINT. The steps run once, in order:
//   1. mark the process as stopping, so /readyz answers 503 `shutting down` (health checks stop routing work here);
//   2. stop accepting connections and let in-flight requests finish (fastify.close()); event streams are closed by
//      their module's `preClose` hook so they never hold the close open (module 08);
//   3. stop the job runner from claiming new jobs (module 08 registers its step);
//   4. drain and destroy the compute pool;
//   5. close the database pool, log one line with the duration, exit 0.
// One timer bounds the whole sequence: past SHUTDOWN_GRACE_MS it logs the step still running and exits 1, and
// PostgreSQL rolls back any transaction that was cut. A second signal never restarts the sequence.

export type Lifecycle = {
  /** True from the first signal on; /readyz reports `shutting down`. */
  readonly stopping: boolean;
  markStopping(): void;
};

export function createLifecycle(): Lifecycle {
  let stopping = false;
  return {
    get stopping() {
      return stopping;
    },
    markStopping() {
      stopping = true;
    },
  };
}

export type ShutdownStep = { name: string; run: () => Promise<void> };

export type ShutdownOptions = {
  lifecycle: Lifecycle;
  /** Ordered steps after the stopping flag: close HTTP, stop the job runner, drain the pool, close the database. */
  steps: readonly ShutdownStep[];
  graceMs: number;
  log: FastifyBaseLogger;
  exit: (code: number) => void;
  now?: () => number;
};

/** Returns the signal handler; the first call runs the sequence, later calls only log. */
export function createShutdown(options: ShutdownOptions): (signal: string) => Promise<void> {
  const now = options.now ?? Date.now;
  let running: Promise<void> | null = null;
  return (signal) => {
    if (running !== null) {
      options.log.warn({ signal }, 'shutdown already in progress');
      return running;
    }
    const started = now();
    options.lifecycle.markStopping();
    options.log.info({ signal, graceMs: options.graceMs }, 'shutting down');
    let current = 'mark stopping';
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        options.log.error(
          { step: current, graceMs: options.graceMs },
          'shutdown grace period exceeded; exiting',
        );
        options.exit(1);
      }
    }, options.graceMs);
    timer.unref();
    running = (async () => {
      let failed = false;
      for (const step of options.steps) {
        current = step.name;
        try {
          await step.run();
        } catch (error) {
          failed = true;
          options.log.error({ err: error, step: step.name }, 'shutdown step failed');
        }
      }
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      options.log.info({ durationMs: now() - started, ok: !failed }, 'shutdown complete');
      options.exit(failed ? 1 : 0);
    })();
    return running;
  };
}
