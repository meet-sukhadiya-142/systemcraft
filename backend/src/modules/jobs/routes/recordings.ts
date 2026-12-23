import {
  createRecordingRequestSchema,
  idSchema,
  listRecordingsResponseSchema,
  recordingSchema,
} from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf } from '#core/http/context.js';
import type { Recordings } from '../recordings.js';

// CONTRACTS §5.13: record a verified job, publish it for judges, list what the session may replay.

export const recordingRoutes: FastifyPluginAsyncZod<{ recordings: Recordings }> = async (
  app,
  { recordings },
) => {
  const tags = ['recordings'];

  app.post(
    '/api/recordings',
    { schema: { tags, body: createRecordingRequestSchema, response: { 201: recordingSchema } } },
    async (request, reply) =>
      reply.code(201).send(await recordings.create(ctxOf(request), request.body)),
  );

  app.post(
    '/api/recordings/:id/publish',
    {
      schema: {
        tags,
        params: z.strictObject({ id: idSchema('rec') }),
        response: { 200: recordingSchema },
      },
    },
    async (request) => recordings.publish(ctxOf(request), request.params.id),
  );

  app.get(
    '/api/recordings',
    { schema: { tags, response: { 200: listRecordingsResponseSchema } } },
    async (request) => ({ recordings: await recordings.list(ctxOf(request)) }),
  );
};
