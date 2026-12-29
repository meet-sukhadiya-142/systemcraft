import {
  AppError,
  type ArchitectureDoc,
  derivationResponseSchema,
  engineRunRequestSchema,
  engineRunResponseSchema,
  idSchema,
  storedRunSchema,
} from '@systemcraft/domain';
import { schema } from '@systemcraft/db';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, type RequestContext } from '#core/http/context.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { RunService } from './service.js';
import { checkPricingSnapshot } from './snapshot.js';

const { graphVersions } = schema;

// CONTRACTS §5.6: explicit canonical runs, stored runs and derivations by JSON Pointer.

export const engineRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext; runs: RunService }> = async (
  app,
  { ctx, runs },
) => {
  const tags = ['engine'];

  app.post(
    '/api/engine/runs',
    { schema: { tags, body: engineRunRequestSchema, response: { 200: engineRunResponseSchema } } },
    async (request) => {
      const c = ctxOf(request);
      const tenant = tenantDb(ctx, c);
      const body = request.body;
      // Running stores a canonical run in the project, so it needs edit access.
      const doc = await tenant(async (tx) => {
        await requireProject(tx, c, body.projectId, 'write');
        if (!body.versionId) return body.doc!;
        const [version] = await tx
          .select({ doc: graphVersions.doc })
          .from(graphVersions)
          .where(
            and(eq(graphVersions.id, body.versionId), eq(graphVersions.projectId, body.projectId)),
          );
        if (!version)
          throw new AppError('E_NOT_FOUND', 'No such version.', {
            details: [{ field: '/versionId' }],
          });
        return version.doc as ArchitectureDoc;
      });
      checkPricingSnapshot(
        doc,
        ctx.bundles.catalog.bundles.pricing.snapshotId,
        body.versionId ? '/versionId' : '/doc/settings/pricingSnapshotId',
      );
      const input = { doc, ...(body.scenario ? { scenario: body.scenario } : {}) };
      const outcome = await runs.run(tenant, body.projectId, input);
      if (outcome.kind === 'invalid') {
        const errors = outcome.issues.filter((i) => i.severity === 'error');
        // The design is fine but the scenario cannot run on it, such as a failure test on the wrong component.
        if (errors.length > 0 && errors.every((i) => i.field?.startsWith('/scenario')))
          throw new AppError('E_VALIDATION', 'This scenario cannot run on this design.', {
            details: errors,
          });
        throw new AppError('E_GRAPH_INVALID', 'The graph has validation errors.', {
          details: outcome.issues,
        });
      }
      return {
        runId: outcome.run.runId,
        inputHash: outcome.result.inputHash,
        resultHash: outcome.run.resultHash,
        cached: outcome.cached,
        durationMs: outcome.run.durationMs,
        result: outcome.result,
      };
    },
  );

  const runParams = z.strictObject({ runId: idSchema('run') });

  /** A run of a project in the active workspace that the caller can read; anything else is 404. */
  const readableRun = (c: RequestContext, runId: string) =>
    tenantDb(
      ctx,
      c,
    )(async (tx) => {
      const run = await runs.get(tx, runId);
      await requireProject(tx, c, run.projectId, 'read').catch((error: unknown) => {
        throw error instanceof AppError && error.code === 'E_NOT_FOUND'
          ? new AppError('E_NOT_FOUND', 'No such run.')
          : error;
      });
      return run;
    });

  app.get(
    '/api/engine/runs/:runId',
    { schema: { tags, params: runParams, response: { 200: storedRunSchema } } },
    async (request) => {
      const { runId, input, result, durationMs } = await readableRun(
        ctxOf(request),
        request.params.runId,
      );
      return { runId, input, result, durationMs };
    },
  );

  app.get(
    '/api/engine/runs/:runId/derivations',
    {
      schema: {
        tags,
        params: runParams,
        querystring: z.strictObject({ pointer: z.string().min(1).max(500) }),
        response: { 200: derivationResponseSchema },
      },
    },
    async (request) => {
      const { result } = await readableRun(ctxOf(request), request.params.runId);
      const pointer = request.query.pointer;
      const derivation = Object.hasOwn(result.derivations, pointer)
        ? result.derivations[pointer]
        : undefined;
      if (!derivation) {
        throw new AppError('E_NOT_FOUND', `No derivation at ${pointer}.`, {
          details: [{ field: 'pointer' }],
        });
      }
      const resolvedInputs = Object.entries(derivation.inputs).flatMap(([name, value]) => {
        if (typeof value === 'number') return [{ name, value }];
        if (typeof value !== 'string') return [];
        const linked = Object.hasOwn(result.derivations, value)
          ? result.derivations[value]
          : undefined;
        return [{ name, value: linked ? linked.value : value }];
      });
      return { pointer, derivation, resolvedInputs };
    },
  );
};
