import { schema } from '@systemcraft/db';
import {
  AppError,
  type ArchitectureDoc,
  createProjectRequestSchema,
  createProjectResponseSchema,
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
  savedVersionSchema,
  saveVersionRequestSchema,
  versionDetailSchema,
  type VersionListItem,
} from '@systemcraft/domain';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, type ModuleContext, requireDb } from '#core/http/context.js';
import {
  ownerColumns,
  ownerMember,
  ownerMemberOn,
  ownerUser,
  ownerUserOn,
  type ProjectAccess,
  requireProject,
} from '#modules/identity/index.js';
import { checkBundles, checkVariants } from './import.js';
import { startDocument } from './samples.js';
import { resolveState, runJoin, type createVersionService } from './service.js';

const { engineRuns, graphVersions, projectMembers, projects } = schema;

// CONTRACTS §5.4–5.5: projects, versions and the head pointer. Every route checks the caller's project role
// (identity module): any member reads, owners and editors change the design.

type VersionService = ReturnType<typeof createVersionService>;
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

const summary = ({ project: row, role, owner }: ProjectAccess) => ({
  projectId: row.id,
  name: row.name,
  accessScope: row.accessScope as 'team' | 'judge',
  headVersionId: row.headVersionId,
  updatedAt: row.updatedAt.toISOString(),
  role,
  owner,
});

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
      const { name, sample } = request.body;
      const { doc, inputOrigins } = startDocument(name, sample, snapshotId);
      const created = await versions.createProject(
        requireDb(ctx),
        authOf(request),
        name,
        doc,
        inputOrigins,
        sample ? 'import' : 'user',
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
      const db = requireDb(ctx);
      const auth = authOf(request);
      const userId = auth.userId;
      if (projectId) await requireProject(db, projectId, userId, 'write');
      checkBundles(file, ctx.bundles.manifest);
      checkVariants(
        file,
        ctx.bundles.catalog.bundles.catalog.variants.map((v) => v.id),
      );
      // Imports, like explicit runs, are rejected rather than stored when invalid or unevaluated (A§12.2).
      const evaluated = await versions.evaluateDoc(db, projectId, file.doc);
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
          db,
          projectId,
          file.doc,
          file.inputOrigins,
          evaluated,
        );
        return reply.code(201).send({ projectId, version });
      }
      const created = await versions.createProject(
        db,
        auth,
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
      const db = requireDb(ctx);
      const { scope, cursor, limit } = request.query;
      const after = cursor ? decodeCursor(cursor) : undefined;
      const rows = await db
        .select({ project: projects, role: projectMembers.role, owner: ownerColumns })
        .from(projects)
        .innerJoin(
          projectMembers,
          and(
            eq(projectMembers.projectId, projects.id),
            eq(projectMembers.userId, authOf(request).userId),
          ),
        )
        .innerJoin(ownerMember, ownerMemberOn)
        .innerJoin(ownerUser, ownerUserOn)
        .where(
          and(
            scope === 'mine' ? eq(projectMembers.role, 'owner') : ne(projectMembers.role, 'owner'),
            after
              ? sql`(${projects.updatedAt}, ${projects.id}) < (${after.updatedAt.toISOString()}::timestamptz, ${after.id})`
              : undefined,
          ),
        )
        .orderBy(desc(projects.updatedAt), desc(projects.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit) as ProjectAccess[];
      const last = page.at(-1)?.project;
      return {
        projects: page.map(summary),
        next: rows.length > limit && last ? encodeCursor(last.updatedAt, last.id) : null,
      };
    },
  );

  app.get(
    '/api/projects/:id',
    { schema: { tags, params: projectParams, response: { 200: projectDetailSchema } } },
    async (request) => {
      const db = requireDb(ctx);
      const access = await requireProject(db, request.params.id, authOf(request).userId, 'read');
      const { project } = access;
      let head = null;
      if (project.headVersionId) {
        const [row] = await db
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
      return { project: summary(access), head, requirement: null, coverage: null };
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
      const db = requireDb(ctx);
      const access = await requireProject(db, request.params.id, authOf(request).userId, 'write');
      const [row] = await db
        .update(projects)
        .set({ name: request.body.name, updatedAt: new Date() })
        .where(eq(projects.id, request.params.id))
        .returning();
      return { project: summary({ ...access, project: row! }) };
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
      const { parentId, clientRev, doc, inputOrigins, changeSummary } = request.body;
      const db = requireDb(ctx);
      await requireProject(db, request.params.id, authOf(request).userId, 'write');
      const saved = await versions.saveVersion(db, request.params.id, {
        parentId,
        clientRev,
        doc,
        inputOrigins,
        changeSummary,
      });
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
      const db = requireDb(ctx);
      const projectId = request.params.id;
      await requireProject(db, projectId, authOf(request).userId, 'read');
      const { before, limit } = request.query;
      let anchor: { createdAt: Date; id: string } | undefined;
      if (before) {
        const [row] = await db
          .select({ createdAt: graphVersions.createdAt, id: graphVersions.id })
          .from(graphVersions)
          .where(and(eq(graphVersions.id, before), eq(graphVersions.projectId, projectId)));
        if (!row)
          throw new AppError('E_NOT_FOUND', 'No such version.', { details: [{ field: 'before' }] });
        anchor = row;
      }
      const rows = await db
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
      const db = requireDb(ctx);
      const [row] = await db
        .select({
          version: graphVersions,
          run: { id: engineRuns.id, resultHash: engineRuns.resultHash },
        })
        .from(graphVersions)
        .innerJoin(
          projectMembers,
          and(
            eq(projectMembers.projectId, graphVersions.projectId),
            eq(projectMembers.userId, authOf(request).userId),
          ),
        )
        .leftJoin(engineRuns, runJoin)
        .where(eq(graphVersions.id, request.params.vid));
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
      const db = requireDb(ctx);
      const projectId = request.params.id;
      const { versionId, expectedHeadVersionId } = request.body;
      await requireProject(db, projectId, authOf(request).userId, 'write');
      return db.transaction(async (tx) => {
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
          .select({ id: graphVersions.id })
          .from(graphVersions)
          .where(and(eq(graphVersions.id, versionId), eq(graphVersions.projectId, projectId)));
        if (!version)
          throw new AppError('E_NOT_FOUND', 'No such version in this project.', {
            details: [{ field: '/versionId' }],
          });
        await tx
          .update(projects)
          .set({ headVersionId: versionId, updatedAt: new Date() })
          .where(eq(projects.id, projectId));
        return { headVersionId: versionId, requirementRev: project.requirementRev };
      });
    },
  );
};
