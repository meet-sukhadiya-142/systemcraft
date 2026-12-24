import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { MessagePort } from 'node:worker_threads';
import { AppError } from '@systemcraft/domain';
import { Piscina } from 'piscina';
import { paths } from '../config/paths.js';
import type { TaskName } from './tasks/index.js';

// Platform §2.4: CPU work runs off the event loop. Created lazily, so a server that never computes
// starts no threads. In development the worker runs TypeScript through the tsx loader.

type TransferList = NonNullable<Parameters<Piscina['run']>[1]>['transferList'] & object;

export interface ComputePool {
  run: <T>(
    task: TaskName,
    input: unknown,
    options: { timeoutMs: number; signal?: AbortSignal; transfer?: MessagePort[] },
  ) => Promise<T>;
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

export function createComputePool(threads: number): ComputePool {
  let pool: Piscina | undefined;
  const get = () =>
    (pool ??= new Piscina({
      ...workerOptions(),
      minThreads: 0,
      maxThreads: threads,
      idleTimeout: 60_000,
    }));

  return {
    async run(task, input, { timeoutMs, signal, transfer }) {
      const timeout = AbortSignal.timeout(timeoutMs);
      try {
        return (await get().run(
          { task, input },
          {
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            // Piscina passes an array on; its type resolves to the options overload of the Node types.
            ...(transfer ? { transferList: transfer as unknown as TransferList } : {}),
          },
        )) as never;
      } catch (error) {
        if (timeout.aborted) {
          throw new AppError(
            'E_ENGINE_TIMEOUT',
            `Compute task "${task}" exceeded ${timeoutMs} ms.`,
          );
        }
        throw error;
      }
    },
    async destroy() {
      await pool?.destroy();
      pool = undefined;
    },
  };
}
