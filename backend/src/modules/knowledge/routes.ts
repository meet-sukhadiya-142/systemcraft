import { schema, type Tx } from '@systemcraft/db';
import {
  AppError,
  type Finding,
  findingSchema,
  findingsQuerySchema,
  type FindingsResponse,
  findingsResponseSchema,
  idSchema,
  jobStatusSchema,
  knowledgeCardParamsSchema,
  knowledgeCardResponseSchema,
  patchFindingRequestSchema,
} from '@systemcraft/domain';
import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext } from '#core/http/context.js';
import { requireProject, tenantDb } from '#modules/identity/index.js';
import type { Checks } from './service.js';

const { findings, graphVersions, jobs, proposals } = schema;
type FindingRow = typeof findings.$inferSelect;

// CONTRACTS §5.3 (approved knowledge cards) and §5.9 (findings), module 10 §2.8.

export const knowledgeRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  checks: Checks;
}> = async (app, { ctx, checks }) => {
  const cards = new Map(ctx.bundles.knowledge.knowledge.cards.map((card) => [card.cardId, card]));

  app.get(
    '/api/knowledge/cards/:id',
    {
      schema: {
        tags: ['knowledge'],
        params: knowledgeCardParamsSchema,
        response: { 200: knowledgeCardResponseSchema },
      },
    },
    async (request) => {
      // Only reviewed cards are in the approved bundle; a draft card is as absent as an unknown one.
      const card = cards.get(request.params.id);
      if (!card) throw new AppError('E_NOT_FOUND', 'No such knowledge card.');
      return card;
    },
  );

  app.get(
    '/api/findings',
    {
      schema: {
        tags: ['knowledge'],
        querystring: findingsQuerySchema,
        response: { 200: findingsResponseSchema },
      },
    },
    async (request) => {
      const { projectId, versionId, proposalId } = request.query;
      if ((versionId === undefined) === (proposalId === undefined)) {
        throw new AppError('E_VALIDATION', 'Give exactly one of versionId and proposalId.', {
          details: [{ field: '/versionId', rule: 'exactly one of versionId and proposalId' }],
        });
      }
      const c = ctxOf(request);
      const tenant = tenantDb(ctx, c);

      if (proposalId !== undefined) {
        return tenant(async (tx) => {
          await requireProject(tx, c, projectId, 'read');
          const [proposal] = await tx
            .select({ applied: proposals.appliedVersionId })
            .from(proposals)
            .where(and(eq(proposals.id, proposalId), eq(proposals.projectId, projectId)));
          if (!proposal) throw new AppError('E_NOT_FOUND', 'No such proposal.');
          const { rows, review } = await latestReview(
            tx,
            projectId,
            { proposalIds: [proposalId] },
            await tx.select().from(findings).where(eq(findings.proposalId, proposalId)),
          );
          const target = {
            kind: 'proposal' as const,
            proposalId,
            appliedVersionId: proposal.applied,
          };
          return { findings: listed(rows.map((row) => checks.toFinding(row, target))), review };
        });
      }

      const version = versionId!;
      const read = () =>
        tenant(async (tx) => {
          await requireProject(tx, c, projectId, 'read');
          const [row] = await tx
            .select({ id: graphVersions.id })
            .from(graphVersions)
            .where(and(eq(graphVersions.id, version), eq(graphVersions.projectId, projectId)));
          if (!row) throw new AppError('E_NOT_FOUND', 'No such version.');
          const own = await tx.select().from(findings).where(eq(findings.versionId, version));
          // A proposal's findings follow it to the version it was applied as (CONTRACTS §3.7).
          const applied = await tx
            .select({ proposalId: proposals.id })
            .from(proposals)
            .where(
              and(
                eq(proposals.projectId, projectId),
                isNotNull(proposals.appliedVersionId),
                eq(proposals.appliedVersionId, version),
              ),
            );
          const proposalIds = applied.map((p) => p.proposalId);
          const viaProposal = proposalIds.length
            ? await tx.select().from(findings).where(inArray(findings.proposalId, proposalIds))
            : [];
          const { rows: all, review } = await latestReview(
            tx,
            projectId,
            { versionId: version, proposalIds },
            [...own, ...viaProposal],
          );
          return {
            own: all.filter((row) => row.versionId !== null),
            viaProposal: all.filter((row) => row.versionId === null),
            review,
          };
        });

      let rows = await read();
      if (!rows.own.some((row) => row.source === 'checklist')) {
        // A version verified after its save (a later run of the same input) or saved while its checks failed has
        // no stored checklist yet; it is computed now and stored if it has findings.
        const refreshed = await checks.refresh(tenant, projectId, version, {
          onlyIfFindings: true,
        });
        if (refreshed && refreshed.findings.length > 0) rows = await read();
      }
      const own = rows.own.map((row) =>
        checks.toFinding(row, { kind: 'version', versionId: version }),
      );
      const viaProposal = rows.viaProposal.map((row) =>
        checks.toFinding(row, {
          kind: 'proposal',
          proposalId: row.proposalId!,
          appliedVersionId: version,
        }),
      );
      return { findings: listed([...own, ...viaProposal]), review: rows.review };
    },
  );

  app.patch(
    '/api/findings/:id',
    {
      schema: {
        tags: ['knowledge'],
        params: z.strictObject({ id: idSchema('fnd') }),
        body: patchFindingRequestSchema,
        response: { 200: findingSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const absent = () => new AppError('E_NOT_FOUND', 'No such finding.');
        const [row] = await tx.select().from(findings).where(eq(findings.id, request.params.id));
        if (!row) throw absent();
        await requireProject(tx, c, row.projectId, 'read').catch(() => {
          throw absent();
        });
        await requireProject(tx, c, row.projectId, 'write');
        // The checklist is computed again after each save, so nothing said about it would last.
        if (row.source !== 'reviewer')
          throw new AppError('E_VALIDATION', 'Only reviewer findings can be dismissed.');
        const { status } = request.body;
        await tx.update(findings).set({ status }).where(eq(findings.id, row.id));
        const [proposal] = row.proposalId
          ? await tx
              .select({ applied: proposals.appliedVersionId })
              .from(proposals)
              .where(eq(proposals.id, row.proposalId))
          : [];
        const finding = checks.toFinding(
          { ...row, status },
          row.proposalId
            ? {
                kind: 'proposal',
                proposalId: row.proposalId,
                appliedVersionId: proposal?.applied ?? null,
              }
            : { kind: 'version', versionId: row.versionId ?? '' },
        );
        if (!finding) throw new AppError('E_INTERNAL', 'The stored finding cannot be read.');
        return finding;
      });
    },
  );

  /**
   * A design can be reviewed again, also after its proposal was applied. Only the latest finished review counts, even
   * when it found nothing; earlier ones stay stored with their jobs.
   */
  async function latestReview(
    tx: Tx,
    projectId: string,
    reviewed: { versionId?: string; proposalIds: string[] },
    rows: FindingRow[],
  ): Promise<{ rows: FindingRow[]; review: FindingsResponse['review'] }> {
    const { versionId, proposalIds } = reviewed;
    const ofDesign = and(
      eq(jobs.projectId, projectId),
      eq(jobs.kind, 'review'),
      or(
        ...(proposalIds.length > 0 ? [inArray(jobs.proposalId, proposalIds)] : []),
        ...(versionId === undefined ? [] : [eq(jobs.versionId, versionId)]),
      ),
    );
    const [finished] = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(ofDesign, eq(jobs.status, 'succeeded')))
      .orderBy(desc(jobs.finishedAt))
      .limit(1);
    const [newest] = await tx
      .select({ id: jobs.id, status: jobs.status })
      .from(jobs)
      .where(ofDesign)
      .orderBy(desc(jobs.createdAt))
      .limit(1);
    return {
      rows: rows.filter((row) => row.source !== 'reviewer' || row.jobId === finished?.id),
      review: newest ? { jobId: newest.id, status: jobStatusSchema.parse(newest.status) } : null,
    };
  }

  function listed(items: (Finding | null)[]): Finding[] {
    return items.filter((f): f is Finding => f !== null).sort(checks.compare);
  }
};
