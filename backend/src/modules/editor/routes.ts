import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type ArchitectureDoc,
  type ConfirmedRequirement,
  createProjectRequestSchema,
  createProjectResponseSchema,
  deleteProjectResponseSchema,
  idSchema,
  importRequestSchema,
  importResponseSchema,
  type InputOrigins,
  type Issue,
  listProjectsQuerySchema,
  listProjectsResponseSchema,
  listVersionsResponseSchema,
  moveHeadRequestSchema,
  moveHeadResponseSchema,
  projectDetailSchema,
  renameProjectRequestSchema,
  renameProjectResponseSchema,
  requirementSpecSchema,
  restoreProjectResponseSchema,
  savedVersionSchema,
  saveVersionRequestSchema,
  versionDetailSchema,
  type VersionListItem,
} from '@systemcraft/domain';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext } from '#core/http/context.js';
import {
  audit,
  canDeleteProject,
  creatorColumns,
  type ProjectAccess,
  projectElsewhere,
  requireProject,
  tenantDb,
} from '#modules/identity/index.js';
import { checkBundles, checkVariants } from './import.js';
import { startDocument } from './samples.js';
import { resolveState, runJoin, type VersionService } from './service.js';

const { engineRuns, graphVersions, projects, requirementRevisions, users } = schema;

// CONTRACTS §5.4–5.5: projects, versions and the head pointer. Every route resolves its project in the
// session's active workspace (module 06 requireProject) inside a tenant transaction: any member reads;
// owners, admins and editors change the design.

type Origin = VersionListItem['origin'];

const encodeCursor = (updatedAt: Date, id: string) =>
  Buffer.from(JSON.stringify([updatedAt.toISOString(), id])).toString('base64url');

function decodeCursor(cursor: string): { updatedAt: Date; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    const updatedAt = new Date(String(iso));
    if (typeof id !== 'string' || Number.isNaN(updatedAt.getTime())) throw new Error('bad cursor');
    return { updatedAt, id };
  } catch {
    throw new AppError('E_BAD_REQUEST', 'The cursor is malformed.', {
      details: [{ field: 'cursor' }],
    });
  }
}

const summary = ({ project: row, role, createdBy }: ProjectAccess) => ({
  projectId: row.id,
  name: row.name,
  workspaceId: row.workspaceId!,
  headVersionId: row.headVersionId,
  updatedAt: row.updatedAt.toISOString(),
  role,
  createdBy,
});

/** A stored requirement revision (GD-22); the route that wrote it validated the spec. */
export function requirementOf(row: typeof requirementRevisions.$inferSelect): ConfirmedRequirement {
  return {
    rev: row.rev,
    spec: requirementSpecSchema.parse(row.spec),
    traits: row.traits,
    source: row.source === 'draft' || row.source === 'sample' ? row.source : 'user',
    confirmed: row.confirmed,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function requirementAt(
  tx: Executor,
  projectId: string,
  rev: number | null,
): Promise<ConfirmedRequirement | null> {
  if (rev === null) return null;
  const [row] = await tx
    .select()
    .from(requirementRevisions)
    .where(and(eq(requirementRevisions.projectId, projectId), eq(requirementRevisions.rev, rev)));
  return row ? requirementOf(row) : null;
}

const projectParams = z.strictObject({ id: idSchema('prj') });

export const editorRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  versions: VersionService;
}> = async (app, { ctx, versions }) => {
  const tags = ['projects'];
  const snapshotId = ctx.bundles.catalog.bundles.pricing.snapshotId;

  app.post(
    '/api/projects',
    {
      schema: {
        tags,
        body: createProjectRequestSchema,
        response: { 201: createProjectResponseSchema },
      },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      if (c.workspace.role === 'viewer') {
        throw new AppError('E_FORBIDDEN_ROLE', 'Viewers cannot create projects in this workspace.');
      }
      const { name, sample } = request.body;
      // A sample (template) is always copied into the caller's own workspace (IAM-02).
      const { doc, inputOrigins, requirement } = startDocument(name, sample, snapshotId);
      const created = await versions.createProject(
        tenantDb(ctx, c),
        c,
        name,
        doc,
        inputOrigins,
        sample ? 'import' : 'user',
        undefined,
        requirement,
      );
      return reply.code(201).send(created);
    },
  );

  app.post(
    '/api/import',
    {
      schema: {
        tags,
        body: importRequestSchema,
        response: { 201: importResponseSchema },
      },
    },
    async (request, reply) => {
      const { projectId, name, file } = request.body;
      const c = ctxOf(request);
      const tenant = tenantDb(ctx, c);
      if (projectId) await tenant((tx) => requireProject(tx, c, projectId, 'write'));
      else if (c.workspace.role === 'viewer') {
        throw new AppError('E_FORBIDDEN_ROLE', 'Viewers cannot create projects in this workspace.');
      }
      checkBundles(file, ctx.bundles.manifest);
      checkVariants(
        file,
        ctx.bundles.catalog.bundles.catalog.variants.map((v) => v.id),
      );
      // Imports, like explicit runs, are rejected rather than stored when invalid or unevaluated (A§12.2).
      const evaluated = await versions.evaluateDoc(tenant, projectId, file.doc);
      if (evaluated.state === 'invalid') {
        throw new AppError('E_GRAPH_INVALID', 'The imported graph has validation errors.', {
          details: evaluated.issues,
        });
      }
      if (evaluated.state === 'pending') {
        throw new AppError(evaluated.runError, 'The engine could not evaluate the import; retry.');
      }
      if (projectId) {
        const version = await versions.appendImport(
          tenant,
          projectId,
          file.doc,
          file.inputOrigins,
          evaluated,
        );
        return reply.code(201).send({ projectId, version });
      }
      const created = await versions.createProject(
        tenant,
        c,
        name,
        file.doc,
        file.inputOrigins,
        'import',
        evaluated,
      );
      return reply
        .code(201)
        .send({ projectId: created.project.projectId, version: created.version });
    },
  );

  app.get(
    '/api/projects',
    {
      schema: {
        tags,
        querystring: listProjectsQuerySchema,
        response: { 200: listProjectsResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const { cursor, limit } = request.query;
      const after = cursor ? decodeCursor(cursor) : undefined;
      const rows = await tenantDb(
        ctx,
        c,
      )((tx) =>
        tx
          .select({ project: projects, creator: creatorColumns })
          .from(projects)
          .leftJoin(users, eq(users.id, projects.createdBy))
          .where(
            and(
              eq(projects.workspaceId, c.workspace.id),
              isNull(projects.deletedAt),
              after
                ? sql`(${projects.updatedAt}, ${projects.id}) < (${after.updatedAt.toISOString()}::timestamptz, ${after.id})`
                : undefined,
            ),
          )
          .orderBy(desc(projects.updatedAt), desc(projects.id))
          .limit(limit + 1),
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1)?.project;
      return {
        projects: page.map(({ project, creator }) =>
          summary({ project, role: c.workspace.role, createdBy: creator }),
        ),
        next: rows.length > limit && last ? encodeCursor(last.updatedAt, last.id) : null,
      };
    },
  );

  app.get(
    '/api/projects/:id',
    { schema: { tags, params: projectParams, response: { 200: projectDetailSchema } } },
    async (request) => {
      const c = ctxOf(request);
      try {
        return await tenantDb(
          ctx,
          c,
        )(async (tx) => {
          const access = await requireProject(tx, c, request.params.id, 'read');
          const { project } = access;
          let head = null;
          if (project.headVersionId) {
            const [row] = await tx
              .select({
                version: graphVersions,
                run: { id: engineRuns.id, resultHash: engineRuns.resultHash },
              })
              .from(graphVersions)
              .leftJoin(engineRuns, runJoin)
              .where(eq(graphVersions.id, project.headVersionId));
            if (row) {
              head = {
                versionId: row.version.id,
                ...resolveState(row.version.inputHash, row.run),
                origin: row.version.origin as Origin,
                createdAt: row.version.createdAt.toISOString(),
              };
            }
          }
          const requirement = await requirementAt(tx, project.id, project.requirementRev);
          // G4 is computed on read for the head against the current requirement (module 10 §2.8), so a
          // requirement-only edit refreshes it without a new engine run.
          const coverage =
            requirement && head?.state === 'verified'
              ? await versions.coverage(tx, project.id, head.versionId)
              : null;
          return { project: summary(access), head, requirement, coverage };
        });
      } catch (error) {
        // IAM-FR-17: a project in another of the caller's workspaces answers 404 naming that workspace.
        if (error instanceof AppError && error.code === 'E_NOT_FOUND') {
          const elsewhere = await projectElsewhere(ctx, c, request.params.id);
          if (elsewhere) {
            throw new AppError('E_NOT_FOUND', 'This project is in another of your workspaces.', {
              details: [{ field: 'projectId', ...elsewhere }],
            });
          }
        }
        throw error;
      }
    },
  );

  app.patch(
    '/api/projects/:id',
    {
      schema: {
        tags,
        params: projectParams,
        body: renameProjectRequestSchema,
        response: { 200: renameProjectResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const access = await requireProject(tx, c, request.params.id, 'write');
        const [row] = await tx
          .update(projects)
          .set({ name: request.body.name, updatedAt: new Date() })
          .where(eq(projects.id, request.params.id))
          .returning();
        return { project: summary({ ...access, project: row! }) };
      });
    },
  );

  /** A deleted project can be restored for an hour, which is what the editor's Undo toast uses. */
  const RESTORE_WINDOW_MS = 60 * 60 * 1000;

  const requireDeletable = (access: ProjectAccess, c: ReturnType<typeof ctxOf>) => {
    if (!canDeleteProject(access.role, access.project.createdBy, c.actor.userId)) {
      throw new AppError(
        'E_FORBIDDEN_ROLE',
        'Only the person who created this project, or a workspace owner or admin, can delete it.',
      );
    }
  };

  app.delete(
    '/api/projects/:id',
    {
      schema: {
        tags,
        params: projectParams,
        response: { 200: deleteProjectResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const access = await requireProject(tx, c, request.params.id, 'write');
        requireDeletable(access, c);
        const deletedAt = new Date();
        await tx.update(projects).set({ deletedAt }).where(eq(projects.id, request.params.id));
        await audit(tx, {
          workspaceId: c.workspace.id,
          actorUserId: c.actor.userId,
          action: 'project.deleted',
          targetType: 'project',
          targetId: request.params.id,
          details: { name: access.project.name },
        });
        return { projectId: request.params.id, deletedAt: deletedAt.toISOString() };
      });
    },
  );

  app.post(
    '/api/projects/:id/restore',
    {
      schema: {
        tags,
        params: projectParams,
        response: { 200: restoreProjectResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const access = await requireProject(tx, c, request.params.id, 'write', {
          includeDeleted: true,
        });
        const { deletedAt } = access.project;
        // Not deleted, or deleted too long ago to undo: answer as for a project that is not there.
        if (!deletedAt || Date.now() - deletedAt.getTime() > RESTORE_WINDOW_MS) {
          throw new AppError('E_NOT_FOUND', 'No such project.', {
            details: [{ field: 'projectId' }],
          });
        }
        requireDeletable(access, c);
        const [row] = await tx
          .update(projects)
          .set({ deletedAt: null, updatedAt: new Date() })
          .where(eq(projects.id, request.params.id))
          .returning();
        await audit(tx, {
          workspaceId: c.workspace.id,
          actorUserId: c.actor.userId,
          action: 'project.undeleted',
          targetType: 'project',
          targetId: request.params.id,
          details: { name: access.project.name },
        });
        return { project: summary({ ...access, project: row! }) };
      });
    },
  );

  app.post(
    '/api/projects/:id/versions',
    {
      schema: {
        tags,
        params: projectParams,
        body: saveVersionRequestSchema,
        response: { 201: savedVersionSchema },
      },
    },
    async (request, reply) => {
      const { parentId, clientRev, doc, inputOrigins, changeSummary, previewSpans } = request.body;
      const c = ctxOf(request);
      const tenant = tenantDb(ctx, c);
      await tenant((tx) => requireProject(tx, c, request.params.id, 'write'));
      const saved = await versions.saveVersion(
        tenant,
        request.params.id,
        { parentId, clientRev, doc, inputOrigins, changeSummary, previewSpans },
        // The count the server keeps of preview–canonical mismatches (CONTRACTS §5.5; target zero).
        (mismatches) =>
          request.log.warn(
            { projectId: request.params.id, mismatches, metric: 'preview_canonical_mismatch' },
            'preview and canonical result hashes differ',
          ),
      );
      return reply.code(201).send(saved);
    },
  );

  app.get(
    '/api/projects/:id/versions',
    {
      schema: {
        tags,
        params: projectParams,
        querystring: z.strictObject({
          before: idSchema('ver').optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        response: { 200: listVersionsResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const projectId = request.params.id;
      const { before, limit } = request.query;
      const rows = await tenantDb(
        ctx,
        c,
      )(async (tx) => {
        await requireProject(tx, c, projectId, 'read');
        let anchor: { createdAt: Date; id: string } | undefined;
        if (before) {
          const [row] = await tx
            .select({ createdAt: graphVersions.createdAt, id: graphVersions.id })
            .from(graphVersions)
            .where(and(eq(graphVersions.id, before), eq(graphVersions.projectId, projectId)));
          if (!row)
            throw new AppError('E_NOT_FOUND', 'No such version.', {
              details: [{ field: 'before' }],
            });
          anchor = row;
        }
        return tx
          .select({
            version: graphVersions,
            run: { id: engineRuns.id, resultHash: engineRuns.resultHash },
          })
          .from(graphVersions)
          .leftJoin(engineRuns, runJoin)
          .where(
            and(
              eq(graphVersions.projectId, projectId),
              anchor
                ? sql`(${graphVersions.createdAt}, ${graphVersions.id}) < (${anchor.createdAt.toISOString()}::timestamptz, ${anchor.id})`
                : undefined,
            ),
          )
          .orderBy(desc(graphVersions.createdAt), desc(graphVersions.id))
          .limit(limit + 1);
      });
      const page = rows.slice(0, limit);
      return {
        versions: page.map(({ version, run }) => {
          const { state, runId } = resolveState(version.inputHash, run);
          return {
            versionId: version.id,
            parentId: version.parentId,
            origin: version.origin as Origin,
            state,
            runId,
            changeSummary: version.changeSummary,
            jobId: version.jobId,
            createdAt: version.createdAt.toISOString(),
          };
        }),
        next: rows.length > limit ? (page.at(-1)?.version.id ?? null) : null,
      };
    },
  );

  app.get(
    '/api/versions/:vid',
    {
      schema: {
        tags,
        params: z.strictObject({ vid: idSchema('ver') }),
        response: { 200: versionDetailSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const row = await tenantDb(
        ctx,
        c,
      )(async (tx) => {
        const [found] = await tx
          .select({
            version: graphVersions,
            run: { id: engineRuns.id, resultHash: engineRuns.resultHash },
          })
          .from(graphVersions)
          .leftJoin(engineRuns, runJoin)
          .where(eq(graphVersions.id, request.params.vid));
        if (!found) return undefined;
        await requireProject(tx, c, found.version.projectId, 'read').catch(() => {
          throw new AppError('E_NOT_FOUND', 'No such version.');
        });
        return found;
      });
      if (!row) throw new AppError('E_NOT_FOUND', 'No such version.');
      const { version, run } = row;
      return {
        versionId: version.id,
        projectId: version.projectId,
        parentId: version.parentId,
        origin: version.origin as Origin,
        doc: version.doc as ArchitectureDoc,
        docHash: version.docHash,
        inputOrigins: version.inputOrigins as InputOrigins,
        requirementRev: version.requirementRev,
        issues: version.issues as Issue[],
        ...resolveState(version.inputHash, run),
        inputHash: version.inputHash,
        jobId: version.jobId,
        createdAt: version.createdAt.toISOString(),
      };
    },
  );

  app.put(
    '/api/projects/:id/head',
    {
      schema: {
        tags,
        params: projectParams,
        body: moveHeadRequestSchema,
        response: { 200: moveHeadResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const projectId = request.params.id;
      const { versionId, expectedHeadVersionId } = request.body;
      return tenantDb(
        ctx,
        c,
      )(async (tx) => {
        await requireProject(tx, c, projectId, 'write');
        const [project] = await tx
          .select()
          .from(projects)
          .where(eq(projects.id, projectId))
          .for('update');
        if (!project) throw new AppError('E_NOT_FOUND', 'No such project.');
        if (project.headVersionId !== expectedHeadVersionId) {
          throw new AppError(
            'E_HEAD_CHANGED',
            `Head moved to ${project.headVersionId ?? 'none'}; reload first.`,
            {
              details: [
                {
                  field: '/expectedHeadVersionId',
                  expected: project.headVersionId,
                  actual: expectedHeadVersionId,
                },
              ],
            },
          );
        }
        const [version] = await tx
          .select({
            id: graphVersions.id,
            requirementRev: graphVersions.requirementRev,
            createdAt: graphVersions.createdAt,
          })
          .from(graphVersions)
          .where(and(eq(graphVersions.id, versionId), eq(graphVersions.projectId, projectId)));
        if (!version)
          throw new AppError('E_NOT_FOUND', 'No such version in this project.', {
            details: [{ field: '/versionId' }],
          });
        // §5.5: moving the head moves the requirement pointer back to the version's revision, unless the
        // user edited the requirement after that version; then their edit is kept.
        let requirementRev = project.requirementRev;
        if (version.requirementRev !== project.requirementRev) {
          const [laterEdit] = await tx
            .select({ rev: requirementRevisions.rev })
            .from(requirementRevisions)
            .where(
              and(
                eq(requirementRevisions.projectId, projectId),
                eq(requirementRevisions.source, 'user'),
                gt(requirementRevisions.createdAt, version.createdAt),
              ),
            )
            .limit(1);
          if (!laterEdit) requirementRev = version.requirementRev;
        }
        await tx
          .update(projects)
          .set({ headVersionId: versionId, requirementRev, updatedAt: new Date() })
          .where(eq(projects.id, projectId));
        await audit(tx, {
          workspaceId: c.workspace.id,
          actorUserId: c.actor.userId,
          action: 'project.restored',
          targetType: 'project',
          targetId: projectId,
          details: { from: project.headVersionId, to: versionId },
        });
        return { headVersionId: versionId, requirementRev };
      });
    },
  );
};
