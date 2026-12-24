import {
  AppError,
  advisorThreadResponseSchema,
  budgetSummarySchema,
  confirmedRequirementSchema,
  decisionReportSchema,
  idSchema,
  projectTracesResponseSchema,
  promptRecordResponseSchema,
  putRequirementRequestSchema,
  putRequirementResponseSchema,
  traceResponseSchema,
} from '@systemcraft/domain';
import { ratesConfirmed, routedModels } from '@systemcraft/llm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf } from '#core/http/context.js';
import { requirementAt } from '#modules/editor/index.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from '../core.js';
import type { ReadModels } from '../readmodels.js';
import { putRequirement } from '../requirements.js';

// CONTRACTS §5.4 (requirement revisions), §5.9 (AI read models) and §5.10 (traces and budget).

const projectParams = z.strictObject({ id: idSchema('prj') });

export const readRoutes: FastifyPluginAsyncZod<{ core: JobsCore; reads: ReadModels }> = async (
  app,
  { core, reads },
) => {
  app.put(
    '/api/projects/:id/requirement',
    {
      schema: {
        tags: ['projects'],
        params: projectParams,
        body: putRequirementRequestSchema,
        response: { 200: putRequirementResponseSchema },
      },
    },
    async (request) => putRequirement(core, ctxOf(request), request.params.id, request.body),
  );

  app.get(
    '/api/projects/:id/requirements/:rev',
    {
      schema: {
        tags: ['projects'],
        params: z.strictObject({ id: idSchema('prj'), rev: z.coerce.number().int().min(1) }),
        response: { 200: confirmedRequirementSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        core.ctx,
        c,
      )(async (tx) => {
        await requireProject(tx, c, request.params.id, 'read');
        const requirement = await requirementAt(tx, request.params.id, request.params.rev);
        if (!requirement) throw new AppError('E_NOT_FOUND', 'No such requirement revision.');
        return requirement;
      });
    },
  );

  app.get(
    '/api/advisor/threads/:id',
    {
      schema: {
        tags: ['ai'],
        params: z.strictObject({ id: idSchema('thr') }),
        response: { 200: advisorThreadResponseSchema },
      },
    },
    async (request) => reads.thread(ctxOf(request), request.params.id),
  );

  app.get(
    '/api/reports/:id',
    {
      schema: {
        tags: ['ai'],
        params: z.strictObject({ id: idSchema('rpt') }),
        response: { 200: decisionReportSchema },
      },
    },
    async (request) => reads.report(ctxOf(request), request.params.id),
  );

  app.get(
    '/api/traces/:traceId',
    {
      schema: {
        tags: ['traces'],
        params: z.strictObject({ traceId: idSchema('trc') }),
        response: { 200: traceResponseSchema },
      },
    },
    async (request) => reads.trace(ctxOf(request), request.params.traceId),
  );

  app.get(
    '/api/traces/:traceId/spans/:spanId/prompt',
    {
      schema: {
        tags: ['traces'],
        params: z.strictObject({ traceId: idSchema('trc'), spanId: idSchema('spn') }),
        response: { 200: promptRecordResponseSchema },
      },
    },
    async (request) => reads.prompt(ctxOf(request), request.params.traceId, request.params.spanId),
  );

  app.get(
    '/api/projects/:id/traces',
    {
      schema: {
        tags: ['traces'],
        params: projectParams,
        querystring: z.strictObject({ limit: z.coerce.number().int().min(1).max(200).default(50) }),
        response: { 200: projectTracesResponseSchema },
      },
    },
    async (request) => ({
      runs: await reads.projectTraces(ctxOf(request), request.params.id, request.query.limit),
    }),
  );

  app.get(
    '/api/budget',
    { schema: { tags: ['traces'], response: { 200: budgetSummarySchema } } },
    async (request) => {
      const c = ctxOf(request);
      // Every routed model of a live provider has a sourced rate and an accepted bound source (module 09).
      const routes = core.ctx.ai.routes();
      const confirmed =
        core.transport.origin === 'live' &&
        routes !== null &&
        ratesConfirmed(routedModels(routes), core.ctx.env.appEnv);
      return core.ledger.summary(core.db, {
        workspaceId: c.workspace.id,
        ratesConfirmed: confirmed,
      });
    },
  );
};
