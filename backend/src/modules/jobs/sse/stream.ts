import { schema, withTenant } from '@systemcraft/db';
import type { MembershipEvent } from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { RequestContext } from '#core/http/context.js';
import { membershipEvents } from '#modules/identity/index.js';
import type { JobsCore } from '../core.js';

const { jobs } = schema;

// Module 08 §2.4 and CONTRACTS §6: subscribe to the bus first, then catch up from the durable cursor, then
// re-query `seq > lastSent` on every wake-up and every 15 s heartbeat, so an event committed between the
// catch-up and the subscription is never lost; duplicates are skipped by `seq`. After `done` (or when the
// cursor already includes it) the stream ends. Removal from the workspace ends it too.

const TERMINAL = new Set(['succeeded', 'degraded', 'failed', 'blocked', 'cancelled']);

export interface StreamRegistry {
  /** Closes every open stream (shutdown phase `sse`). */
  closeAll(): void;
  open(): number;
}

export function createStreams(core: JobsCore): StreamRegistry & {
  stream(
    request: FastifyRequest,
    reply: FastifyReply,
    c: RequestContext,
    jobId: string,
    after: number,
  ): void;
} {
  const closers = new Set<() => void>();

  return {
    closeAll() {
      for (const close of [...closers]) close();
    },
    open: () => closers.size,

    stream(request, reply, c, jobId, after) {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        'x-accel-buffering': 'no',
        connection: 'keep-alive',
      });
      res.flushHeaders();

      let lastSent = after;
      let closed = false;
      let pumping: Promise<void> | null = null;
      let again = false;

      const onMembership = (event: MembershipEvent) => {
        if (
          event.type === 'member_removed' &&
          event.workspaceId === c.workspace.id &&
          event.userId === c.actor.userId
        ) {
          close();
        }
      };
      const unsubscribe = core.bus.subscribe(jobId, () => void pump());
      const heartbeat = setInterval(() => {
        if (closed) return;
        res.write(': ping\n\n');
        void pump();
      }, core.timings.heartbeatMs);
      heartbeat.unref();

      function close() {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(heartbeat);
        membershipEvents.off('membership', onMembership);
        closers.delete(close);
        res.end();
      }

      async function drain() {
        do {
          again = false;
          const { events, job } = await withTenant(core.db, c.workspace.id, async (tx) => ({
            events: await core.events.since(tx, jobId, lastSent),
            job: (
              await tx
                .select({ status: jobs.status, lastSeq: jobs.lastSeq })
                .from(jobs)
                .where(eq(jobs.id, jobId))
            )[0],
          }));
          for (const event of events) {
            if (closed) return;
            if (event.seq <= lastSent) continue;
            res.write(
              `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`,
            );
            lastSent = event.seq;
            if (event.type === 'done') {
              close();
              return;
            }
          }
          // The job is gone from this workspace, or the cursor already includes `done`.
          if (!job || (TERMINAL.has(job.status) && lastSent >= job.lastSeq)) {
            close();
            return;
          }
        } while (again && !closed);
      }

      function pump(): Promise<void> {
        if (closed) return Promise.resolve();
        if (pumping) {
          again = true;
          return pumping;
        }
        pumping = drain()
          .catch(() => close())
          .finally(() => {
            pumping = null;
          });
        return pumping;
      }

      closers.add(close);
      membershipEvents.on('membership', onMembership);
      request.raw.on('close', close);
      void pump();
    },
  };
}
