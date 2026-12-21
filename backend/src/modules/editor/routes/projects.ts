import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  CreateProjectRequest,
  CreateProjectResponse,
  GetProjectResponse,
  ListProjectsQuery,
  ListProjectsResponse,
  ProjectParams,
  RenameProjectRequest,
  RenameProjectResponse,
} from '@systemcraft/domain';
import { requireAccess } from '../../identity/index.js';
import type { ServiceDeps } from '../../../core/context.js';
import { createProject, getProject, listProjects, renameProject } from '../projects.js';
import { errorResponses } from '../../../core/http/route-helpers.js';

// CONTRACTS §5.4: create (blank or a seeded sample), list (own scope, keyset paging), read and rename.

export const projectRoutes: FastifyPluginAsyncZod<{ deps: ServiceDeps }> = async (
  app,
  { deps },
) => {
  app.post(
    '/api/projects',
    {
      schema: {
        tags: ['projects'],
        summary: 'Create a blank project or copy a seeded sample',
        body: CreateProjectRequest,
        response: { 201: CreateProjectResponse, ...errorResponses },
      },
    },
    async (request, reply) => {
      const created = await createProject(deps, request.log, requireAccess(request), request.body);
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/api/projects',
    {
      schema: {
        tags: ['projects'],
        summary: "The caller's projects, most recently updated first",
        querystring: ListProjectsQuery,
        response: { 200: ListProjectsResponse, ...errorResponses },
      },
    },
    async (request) => listProjects(deps.db, requireAccess(request), request.query),
  );

  app.get(
    '/api/projects/:id',
    {
      schema: {
        tags: ['projects'],
        summary: 'A project with its head and confirmed requirement',
        params: ProjectParams,
        response: { 200: GetProjectResponse, ...errorResponses },
      },
    },
    async (request) => getProject(deps.db, requireAccess(request), request.params.id),
  );

  app.patch(
    '/api/projects/:id',
    {
      schema: {
        tags: ['projects'],
        summary: 'Rename a project (no new version)',
        params: ProjectParams,
        body: RenameProjectRequest,
        response: { 200: RenameProjectResponse, ...errorResponses },
      },
    },
    async (request) => ({
      project: await renameProject(
        deps.db,
        requireAccess(request),
        request.params.id,
        request.body.name,
      ),
    }),
  );
};
