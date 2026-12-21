import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  DiffParams,
  ListVersionsQuery,
  ListVersionsResponse,
  ProjectParams,
  SaveVersionRequest,
  SavedVersion,
  SetHeadRequest,
  SetHeadResponse,
  VersionDetail,
  VersionDiff,
  VersionParams,
} from '@systemcraft/domain';
import { requireAccess } from '../../identity/index.js';
import type { ServiceDeps } from '../../../core/context.js';
import { diffVersions, getVersion, listVersions, saveVersion, setHead } from '../versions.js';
import { errorResponses } from '../../../core/http/route-helpers.js';

// CONTRACTS §5.5: save (three states), history, a version, a diff and moving the head.

export const versionRoutes: FastifyPluginAsyncZod<{ deps: ServiceDeps }> = async (
  app,
  { deps },
) => {
  app.post(
    '/api/projects/:id/versions',
    {
      schema: {
        tags: ['versions'],
        summary: 'Save a version (autosave and explicit saves)',
        params: ProjectParams,
        body: SaveVersionRequest,
        response: { 201: SavedVersion, ...errorResponses },
      },
    },
    async (request, reply) => {
      const saved = await saveVersion(
        deps,
        request.log,
        requireAccess(request),
        { projectId: request.params.id, traceId: request.traceId },
        request.body,
      );
      return reply.code(201).send(saved);
    },
  );

  app.get(
    '/api/projects/:id/versions',
    {
      schema: {
        tags: ['versions'],
        summary: 'Version history, newest first',
        params: ProjectParams,
        querystring: ListVersionsQuery,
        response: { 200: ListVersionsResponse, ...errorResponses },
      },
    },
    async (request) =>
      listVersions(deps.db, requireAccess(request), request.params.id, request.query),
  );

  app.get(
    '/api/versions/:vid',
    {
      schema: {
        tags: ['versions'],
        summary: 'A version, its state resolved through the input hash',
        params: VersionParams,
        response: { 200: VersionDetail, ...errorResponses },
      },
    },
    async (request) => getVersion(deps.db, requireAccess(request), request.params.vid),
  );

  app.get(
    '/api/versions/:a/diff/:b',
    {
      schema: {
        tags: ['versions'],
        summary: 'Differences between two versions of a project (layout excluded)',
        params: DiffParams,
        response: { 200: VersionDiff, ...errorResponses },
      },
    },
    async (request) =>
      diffVersions(deps.db, requireAccess(request), request.params.a, request.params.b),
  );

  app.put(
    '/api/projects/:id/head',
    {
      schema: {
        tags: ['versions'],
        summary: 'Undo, redo or restore: move the head',
        params: ProjectParams,
        body: SetHeadRequest,
        response: { 200: SetHeadResponse, ...errorResponses },
      },
    },
    async (request) => setHead(deps.db, requireAccess(request), request.params.id, request.body),
  );
};
