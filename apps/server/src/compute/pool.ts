import { availableParallelism } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Piscina } from 'piscina';
import {
  AppError,
  type BundleManifest,
  type EngineInput,
  type EngineResult,
} from '@systemcraft/domain';

// DEV-4 §3.4: one Piscina pool per process. Tasks carry only inputs; each thread loads and verifies the bundles once.

/** CONTRACTS §5.5: the canonical run's budget on the save path and for explicit runs. */
export const EVALUATE_TIMEOUT_MS = 2_000;

export type Evaluation = { result: EngineResult; durationMs: number };

export type ComputePool = {
  /** Rejects with AppError E_ENGINE_TIMEOUT when the task runs past the timeout; the thread is then replaced. */
  evaluate(input: EngineInput, options?: { timeoutMs?: number }): Promise<Evaluation>;
  close(): Promise<void>;
};

/** What every worker thread receives: the manifest its loaded bundles must match. */
export type WorkerData = { manifest: BundleManifest };

export type PiscinaPoolOptions = {
  filename: string;
  workerData: unknown;
  maxThreads?: number;
};

export function defaultThreadCount(): number {
  return Math.max(2, availableParallelism() - 1);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function createPiscinaPool(options: PiscinaPoolOptions): ComputePool {
  const maxThreads = options.maxThreads ?? defaultThreadCount();
  const pool = new Piscina<{ input: EngineInput }, EngineResult>({
    filename: options.filename,
    workerData: options.workerData,
    minThreads: Math.min(2, maxThreads),
    maxThreads,
    // From source, the worker is TypeScript and loads through the same tsx loader as the main thread, resolved from
    // this package so that a pool started from another directory (Vitest runs at the repository root) finds it.
    execArgv: options.filename.endsWith('.ts') ? ['--import', import.meta.resolve('tsx')] : [],
  });
  return {
    async evaluate(input, { timeoutMs = EVALUATE_TIMEOUT_MS } = {}) {
      const started = performance.now();
      try {
        const result = await pool.run(
          { input },
          { name: 'evaluate', signal: AbortSignal.timeout(timeoutMs) },
        );
        return { result, durationMs: performance.now() - started };
      } catch (error) {
        if (isAbortError(error)) {
          throw new AppError('E_ENGINE_TIMEOUT', `Evaluation exceeded ${timeoutMs} ms`, {
            cause: error,
          });
        }
        throw error;
      }
    },
    close() {
      return pool.close();
    },
  };
}
