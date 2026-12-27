import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { AppError } from '@systemcraft/domain';
import { Piscina } from 'piscina';
import { paths } from '../config/paths.js';
import type { TaskName } from './tasks/index.js';

// Platform §2.4: CPU work runs off the event loop. Created lazily, so a process that never computes
// starts no threads; the server warms it at startup, and one thread then stays ready. In development the worker runs TypeScript through the tsx loader.

type TransferList = NonNullable<Parameters<Piscina['run']>[1]>['transferList'] & object;

/** How long a task may wait for a thread: one may have to start, or be busy with other work. */
export const START_LIMIT_MS = 15_000;

export interface ComputePool {
  /** `timeoutMs` is for the task itself, from the moment it begins on its thread. */
  run: <T>(
    task: TaskName,
    input: unknown,
    options: { timeoutMs: number; signal?: AbortSignal; transfer?: MessagePort[] },
  ) => Promise<T>;
  /** Starts the thread that stays ready, so that the first request does not wait for it. */
  warm: () => Promise<void>;
  destroy: () => Promise<void>;
}

function workerOptions() {
  if (paths.compiled) return { filename: join(paths.backend, 'dist/core/compute/worker.js') };
  const tsx = pathToFileURL(createRequire(join(paths.backend, 'package.json')).resolve('tsx')).href;
  return {
    filename: join(paths.backend, 'src/core/compute/worker.ts'),
    execArgv: ['--import', tsx],
  };
}

export function createComputePool(
  threads: number,
  { startLimitMs = START_LIMIT_MS }: { startLimitMs?: number } = {},
): ComputePool {
  let pool: Piscina | undefined;
  const get = () =>
    (pool ??= new Piscina({
      ...workerOptions(),
      minThreads: 1,
      maxThreads: threads,
      idleTimeout: 60_000,
    }));

  const attempt = async <T>(
    task: TaskName,
    input: unknown,
    { timeoutMs, signal, transfer }: Parameters<ComputePool['run']>[2],
    startLimit: number,
  ): Promise<T> => {
    const limit = new AbortController();
    /** What ran out, for the message; null while nothing has. */
    let over: string | null = null;
    const after = (ms: number, message: string) =>
      setTimeout(() => {
        over = message;
        limit.abort();
      }, ms);
    let timer = after(startLimit, `did not start within ${startLimit} ms`);
    const { port1: here, port2: there } = new MessageChannel();
    here.once('message', () => {
      if (over !== null) return;
      clearTimeout(timer);
      timer = after(timeoutMs, `exceeded ${timeoutMs} ms`);
    });
    try {
      return (await get().run(
        { task, input, started: there },
        {
          signal: signal ? AbortSignal.any([signal, limit.signal]) : limit.signal,
          // Piscina passes an array on; its type resolves to the options overload of the Node types.
          transferList: [...(transfer ?? []), there] as unknown as TransferList,
        },
      )) as never;
    } catch (error) {
      if (over !== null && !signal?.aborted)
        throw new AppError('E_ENGINE_TIMEOUT', `Compute task "${task}" ${over}.`);
      throw error;
    } finally {
      clearTimeout(timer);
      here.close();
    }
  };

  return {
    run: (task, input, options) => attempt(task, input, options, startLimitMs),
    async warm() {
      await attempt('ping', {}, { timeoutMs: START_LIMIT_MS }, START_LIMIT_MS);
    },
    async destroy() {
      await pool?.destroy();
      pool = undefined;
    },
  };
}
