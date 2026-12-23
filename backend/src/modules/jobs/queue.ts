import type { DbHandle } from '@systemcraft/db';
import { PgBoss } from 'pg-boss';
import type { QueueName } from './kinds.js';

// Module 08 §2.3 "Queues": pg-boss carries only { jobId }; the jobs table owns attempts, leases and retries,
// so pg-boss's own retry limit is 0 and its expiry sits above the longest attempt deadline (300 s bound).
// pg-boss runs on the application's pool (its IDatabase adapter), so it uses the same role and credentials.

export interface JobQueue {
  start(): Promise<void>;
  /** Idempotent per key: a duplicate send of the same dispatch is absorbed. */
  send(queue: QueueName, jobId: string, key: string, priority: number): Promise<void>;
  work(
    queue: QueueName,
    concurrency: number,
    handler: (jobId: string) => Promise<void>,
  ): Promise<void>;
  stop(): Promise<void>;
}

const EXPIRE_SEC = 900;

export function pgBossQueue(
  handle: DbHandle,
  options: { log: () => { warn(o: object, m: string): void } },
): JobQueue {
  const boss = new PgBoss({
    db: { executeSql: (text, values) => handle.pool.query(text, values) },
    schema: 'pgboss',
    supervise: true,
    schedule: false,
  });
  boss.on('error', (error) =>
    options
      .log()
      .warn({ error: error instanceof Error ? error.message : 'unknown' }, 'pg-boss error'),
  );
  const queues = new Set<QueueName>();

  async function ensure(queue: QueueName) {
    if (queues.has(queue)) return;
    // `exclusive`: one queued or active message per singleton key (the dispatch key).
    await boss.createQueue(queue, {
      policy: 'exclusive',
      retryLimit: 0,
      expireInSeconds: EXPIRE_SEC,
    });
    queues.add(queue);
  }

  return {
    async start() {
      await boss.start();
    },
    async send(queue, jobId, key, priority) {
      await ensure(queue);
      await boss.send(
        queue,
        { jobId },
        { singletonKey: key, priority, retryLimit: 0, expireInSeconds: EXPIRE_SEC },
      );
    },
    async work(queue, concurrency, handler) {
      await ensure(queue);
      await boss.work<{ jobId: string }>(
        queue,
        { localConcurrency: concurrency, batchSize: 1, pollingIntervalSeconds: 0.5 },
        async (messages) => {
          for (const message of messages) await handler(message.data.jobId);
        },
      );
    },
    async stop() {
      await boss.stop({ graceful: true, timeout: 5000, close: false });
    },
  };
}
