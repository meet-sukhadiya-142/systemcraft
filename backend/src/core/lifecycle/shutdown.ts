// PLT-11 · Graceful shutdown. Modules register hooks in a phase; the kernel runs the phases in order,
// once. Exit 0 when every hook finishes within the grace period, else exit 1 naming the stuck hook.

import { loggableError } from '../http/errors.js';

export const SHUTDOWN_PHASES = ['sse', 'http', 'jobs', 'compute', 'database'] as const;
export type ShutdownPhase = (typeof SHUTDOWN_PHASES)[number];

interface Logger {
  info: (obj: object, msg: string) => void;
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

export interface Lifecycle {
  /** True from the first signal; /readyz then answers 503 "shutting down". */
  readonly stopping: boolean;
  onShutdown: (phase: ShutdownPhase, name: string, hook: () => Promise<void> | void) => void;
  /** Runs every hook in phase order and resolves with the exit code; later calls are ignored. */
  shutdown: (reason: string) => Promise<number>;
}

/** `log` is read when shutdown starts, so the lifecycle can exist before the app and its logger. */
export function createLifecycle(options: { graceMs: number; log: () => Logger }): Lifecycle {
  const hooks: { phase: ShutdownPhase; name: string; hook: () => Promise<void> | void }[] = [];
  let running: Promise<number> | undefined;

  const runHooks = async (state: { current: string }) => {
    for (const phase of SHUTDOWN_PHASES) {
      for (const entry of hooks.filter((h) => h.phase === phase)) {
        state.current = `${phase}/${entry.name}`;
        try {
          await entry.hook();
        } catch (error) {
          options
            .log()
            .error({ hook: state.current, error: loggableError(error) }, 'shutdown hook failed');
        }
      }
    }
  };

  return {
    get stopping() {
      return running !== undefined;
    },
    onShutdown(phase, name, hook) {
      hooks.push({ phase, name, hook });
    },
    shutdown(reason) {
      if (running) {
        options.log().warn({ reason }, 'shutdown already in progress; signal ignored');
        return running;
      }
      options.log().info({ reason, graceMs: options.graceMs }, 'shutting down');
      const state = { current: 'start' };
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<number>((resolve) => {
        timer = setTimeout(() => {
          options.log().error({ hook: state.current }, 'shutdown grace period exceeded');
          resolve(1);
        }, options.graceMs);
        timer.unref();
      });
      running = Promise.race([runHooks(state).then(() => 0), timeout]).finally(() =>
        clearTimeout(timer),
      );
      return running;
    },
  };
}
