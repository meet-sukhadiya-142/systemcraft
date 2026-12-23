import type { JobsCore } from './core.js';
import { createDispatcher } from './dispatcher.js';
import { QUEUES } from './kinds.js';
import type { JobQueue } from './queue.js';
import { claim, runAttempt, type RunningAttempt } from './runner.js';
import { bootReclaim, createSweeper } from './sweeper.js';

// Module 08 §2.2 index.ts: with ROLE all (the core release) or worker, this process runs the dispatcher,
// both queue workers and the sweeper. Boot reclaim runs before the workers subscribe.

export interface Worker {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** True once boot reclaim ran and both queues are subscribed (readiness `jobRunner`). */
  running(): boolean;
  /** Attempts running on this process (tests read it). */
  active: Map<string, RunningAttempt>;
  dispatcher: ReturnType<typeof createDispatcher>;
  sweeper: ReturnType<typeof createSweeper>;
}

export function createWorker(core: JobsCore, queue: JobQueue): Worker {
  const active = new Map<string, RunningAttempt>();
  const dispatcher = createDispatcher(core, queue);
  const sweeper = createSweeper(core, active);
  let started = false;
  let subscribed = false;

  const handle = async (jobId: string) => {
    const claimed = await claim(core, jobId);
    // Zero rows: already running, finished, cancelled or out of attempts; the message is acknowledged.
    if (claimed) await runAttempt(core, claimed, active);
  };

  return {
    active,
    dispatcher,
    sweeper,
    async start() {
      if (started) return;
      started = true;
      await queue.start();
      await bootReclaim(core);
      await queue.work(QUEUES.llm, core.ctx.env.jobs.llmConcurrency, handle);
      await queue.work(QUEUES.alt, core.ctx.env.jobs.altConcurrency, handle);
      dispatcher.start();
      sweeper.start();
      subscribed = true;
    },
    running: () => subscribed,
    async stop() {
      if (!started) return;
      started = false;
      subscribed = false;
      await dispatcher.stop();
      await sweeper.stop();
      await queue.stop();
    },
  };
}
