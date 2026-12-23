import { EventEmitter } from 'node:events';

// Module 08 §2.4: the bus only wakes SSE readers; PostgreSQL stays the source of truth. The core release runs
// one process (ROLE=all), so the bus is in memory; the LISTEN/NOTIFY variant for split roles arrives with
// OPS-01. A missed wake-up costs at most one heartbeat, because every heartbeat re-queries.

export interface EventBus {
  /** Called only after the transaction that appended the job's events has committed. */
  publish(jobId: string): void;
  /** Returns the unsubscribe function. */
  subscribe(jobId: string, wake: () => void): () => void;
}

export function createMemoryBus(): EventBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  return {
    publish: (jobId) => {
      emitter.emit(jobId);
    },
    subscribe(jobId, wake) {
      emitter.on(jobId, wake);
      return () => {
        emitter.off(jobId, wake);
      };
    },
  };
}
