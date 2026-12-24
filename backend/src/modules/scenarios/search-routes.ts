import {
  AppError,
  certificateSchema,
  coverageRecordSchema,
  idSchema,
  searchScopeSchema,
} from '@systemcraft/domain';
import type { Executor } from '@systemcraft/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, type RequestContext } from '#core/http/context.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { SearchService } from './search.js';

// CONTRACTS §5.12: the stored records of a search, immutable once written.

export const searchRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  search: SearchService;
}> = async (app, { ctx, search }) => {
  const tags = ['search'];

  /** A record of a project in the caller's workspace; 404 for anything else. */
  const load = <T>(
    c: RequestContext,
    what: string,
    read: (tx: Executor) => Promise<{ projectId: string; record: T }>,
  ): Promise<T> =>
    tenantDb(
      ctx,
      c,
    )(async (tx) => {
      const { projectId, record } = await read(tx);
      await requireProject(tx, c, projectId, 'read').catch(() => {
        throw new AppError('E_NOT_FOUND', `No such ${what}.`);
      });
      return record;
    });

  app.get(
    '/api/search/scopes/:scopeId',
    {
      schema: {
        tags,
        params: z.strictObject({ scopeId: idSchema('scp') }),
        response: { 200: searchScopeSchema },
      },
    },
    async (request) =>
      load(ctxOf(request), 'search scope', (tx) => search.read.scope(tx, request.params.scopeId)),
  );

  app.get(
    '/api/search/coverage/:coverageId',
    {
      schema: {
        tags,
        params: z.strictObject({ coverageId: idSchema('cov') }),
        response: { 200: coverageRecordSchema },
      },
    },
    async (request) =>
      load(ctxOf(request), 'coverage record', (tx) =>
        search.read.coverage(tx, request.params.coverageId),
      ),
  );

  app.get(
    '/api/search/certificates/:certificateId',
    {
      schema: {
        tags,
        params: z.strictObject({ certificateId: idSchema('crt') }),
        response: { 200: certificateSchema },
      },
    },
    async (request) =>
      load(ctxOf(request), 'certificate', (tx) =>
        search.read.certificate(tx, request.params.certificateId),
      ),
  );
};
