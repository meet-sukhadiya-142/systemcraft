import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  DerivationQuery,
  DerivationResponse,
  RunParams,
  RunRequest,
  RunResponse,
  StoredRun,
} from '@systemcraft/domain';
import { requireAccess } from '../../identity/index.js';
import type { ServiceDeps } from '../../../core/context.js';
import { explicitRun, getDerivation, getRun } from '../engine-runs.js';
import { errorResponses } from '../../../core/http/route-helpers.js';

// CONTRACTS §5.6: explicit canonical runs, stored runs and derivations.

export const engineRoutes: FastifyPluginAsyncZod<{ deps: ServiceDeps }> = async (app, { deps }) => {
  app.post(
    '/api/engine/runs',
    {
      schema: {
        tags: ['engine'],
        summary: 'Evaluate a saved version or an unsaved document',
        body: RunRequest,
        response: { 200: RunResponse, ...errorResponses },
      },
    },
    async (request) => explicitRun(deps, request.log, requireAccess(request), request.body),
  );

  app.get(
    '/api/engine/runs/:runId',
    {
      schema: {
        tags: ['engine'],
        summary: 'A stored run',
        params: RunParams,
        response: { 200: StoredRun, ...errorResponses },
      },
    },
    async (request) => getRun(deps, requireAccess(request), request.params.runId),
  );

  app.get(
    '/api/engine/runs/:runId/derivations',
    {
      schema: {
        tags: ['engine'],
        summary: 'How one result value was derived',
        params: RunParams,
        querystring: DerivationQuery,
        response: { 200: DerivationResponse, ...errorResponses },
      },
    },
    async (request) =>
      getDerivation(deps, requireAccess(request), request.params.runId, request.query.pointer),
  );
};
