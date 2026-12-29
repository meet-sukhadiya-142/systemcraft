import {
  AppError,
  applyJobRequestSchema,
  applyJobResponseSchema,
  cancelJobResponseSchema,
  createJobRequestSchema,
  createJobResponseSchema,
  idSchema,
  jobSchema,
} from '@systemcraft/domain';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf } from '#core/http/context.js';
import { tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from '../core.js';
import { applyJob, cancelJob } from '../proposals.js';
import type { ReadModels } from '../readmodels.js';
import type { createStreams } from '../sse/stream.js';
import { submitJob } from '../submit.js';

// CONTRACTS §5.8 and §6: submit, read, cancel, apply and the event stream.

const params = z.strictObject({ id: idSchema('job') });

/**
 * The AI job limit's 429 (AI-03): `Retry-After` carries its wait, and the general per-minute limit's headers
 * are dropped, since they describe another limit and would suggest quota is left.
 */
function limitedBy(reply: FastifyReply, error: AppError): void {
  const wait = error.details.find((d) => typeof d.retryAfterSec === 'number')?.retryAfterSec;
  if (typeof wait === 'number') reply.header('retry-after', String(wait));
  for (const name of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
    reply.removeHeader(name);
  }
}

export const jobRoutes: FastifyPluginAsyncZod<{
  core: JobsCore;
  reads: ReadModels;
  streams: ReturnType<typeof createStreams>;
}> = async (app, { core, reads, streams }) => {
  const tags = ['jobs'];

  app.post(
    '/api/jobs',
    {
      schema: {
        tags,
        body: createJobRequestSchema,
        response: { 200: createJobResponseSchema, 202: createJobResponseSchema },
      },
    },
    async (request, reply) => {
      const submitted = await submitJob(core, ctxOf(request), request.body).catch(
        (error: unknown) => {
          if (error instanceof AppError && error.code === 'E_RATE_LIMITED') limitedBy(reply, error);
          throw error;
        },
      );
      return reply.code(submitted.created ? 202 : 200).send({
        jobId: submitted.jobId,
        status: submitted.status,
        eventsUrl: `/api/jobs/${submitted.jobId}/events`,
      });
    },
  );

  app.get(
    '/api/jobs/:id',
    { schema: { tags, params, response: { 200: jobSchema } } },
    async (request) => reads.job(ctxOf(request), request.params.id),
  );

  app.post(
    '/api/jobs/:id/cancel',
    {
      schema: {
        tags,
        params,
        response: { 200: cancelJobResponseSchema, 202: cancelJobResponseSchema },
      },
    },
    async (request, reply) => {
      const outcome = await cancelJob(core, ctxOf(request), request.params.id);
      return reply.code(outcome.status === 'cancelled' ? 200 : 202).send(outcome);
    },
  );

  app.post(
    '/api/jobs/:id/apply',
    {
      schema: {
        tags,
        params,
        body: applyJobRequestSchema,
        response: { 201: applyJobResponseSchema },
      },
    },
    async (request, reply) => {
      const applied = await applyJob(core, ctxOf(request), request.params.id, request.body);
      return reply.code(201).send(applied);
    },
  );

  app.get(
    '/api/jobs/:id/events',
    {
      schema: {
        tags,
        params,
        querystring: z.strictObject({ lastEventId: z.coerce.number().int().min(0).optional() }),
        description:
          'Server-sent events (text/event-stream): `id: <seq>`, `event: <type>`, `data: <JobEvent.data>`; resumes after `Last-Event-ID` (CONTRACTS §6).',
      },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      const header = request.headers['last-event-id'];
      const fromHeader =
        typeof header === 'string' && /^\d+$/.test(header) ? Number(header) : undefined;
      const after = fromHeader ?? request.query.lastEventId ?? 0;
      // Authorise the project before the response is hijacked, so a foreign job is an ordinary 404.
      await tenantDb(core.ctx, c)((tx) => reads.readableJob(tx, c, request.params.id));
      streams.stream(request, reply, c, request.params.id, after);
      return reply;
    },
  );
};
