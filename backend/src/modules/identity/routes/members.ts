import { schema } from '@systemcraft/db';
import {
  AppError,
  addMemberRequestSchema,
  idSchema,
  listMembersResponseSchema,
  type ProjectMember,
  type ProjectRole,
  updateMemberRequestSchema,
} from '@systemcraft/domain';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { type Executor, requireProject } from '../access.js';
import { findUserByEmail } from '../accounts.js';

const { projectMembers, users } = schema;

const params = z.strictObject({ id: idSchema('prj') });
const memberParams = z.strictObject({ id: idSchema('prj'), userId: idSchema('usr') });

async function listMembers(db: Executor, projectId: string): Promise<ProjectMember[]> {
  const rows = await db
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      role: projectMembers.role,
      addedAt: projectMembers.createdAt,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(
      sql`CASE ${projectMembers.role} WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END`,
      asc(projectMembers.createdAt),
      asc(users.id),
    );
  return rows.map((row) => ({
    ...row,
    role: row.role as ProjectRole,
    addedAt: row.addedAt.toISOString(),
  }));
}

// CONTRACTS §5.1 project members: any member can see who has access; only the owner shares.
export const memberRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (app, { ctx }) => {
  const tags = ['projects'];
  const response = { 200: listMembersResponseSchema };

  app.get('/api/projects/:id/members', { schema: { tags, params, response } }, async (request) => {
    const db = requireDb(ctx);
    await requireProject(db, request.params.id, authOf(request).userId, 'read');
    return { members: await listMembers(db, request.params.id) };
  });

  app.post(
    '/api/projects/:id/members',
    { schema: { tags, params, body: addMemberRequestSchema, response } },
    async (request) => {
      const db = requireDb(ctx);
      const { userId } = authOf(request);
      const projectId = request.params.id;
      await requireProject(db, projectId, userId, 'manage');
      const target = await findUserByEmail(db, request.body.email);
      if (!target) {
        throw new AppError(
          'E_NOT_FOUND',
          'No account uses this email yet. Ask them to sign up first, then share again.',
          { details: [{ field: '/email' }] },
        );
      }
      if (target.id === userId) {
        throw new AppError('E_VALIDATION', 'You already own this project.', {
          details: [{ field: '/email' }],
        });
      }
      await db
        .insert(projectMembers)
        .values({ projectId, userId: target.id, role: request.body.role, addedBy: userId })
        .onConflictDoUpdate({
          target: [projectMembers.projectId, projectMembers.userId],
          set: { role: request.body.role },
          setWhere: ne(projectMembers.role, 'owner'),
        });
      return { members: await listMembers(db, projectId) };
    },
  );

  app.patch(
    '/api/projects/:id/members/:userId',
    { schema: { tags, params: memberParams, body: updateMemberRequestSchema, response } },
    async (request) => {
      const db = requireDb(ctx);
      const { id: projectId, userId: target } = request.params;
      await requireProject(db, projectId, authOf(request).userId, 'manage');
      const [row] = await db
        .select({ role: projectMembers.role })
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target)));
      if (!row) throw new AppError('E_NOT_FOUND', 'This person is not a member of the project.');
      if (row.role === 'owner') {
        throw new AppError('E_FORBIDDEN_ROLE', "The owner's role can't be changed.");
      }
      await db
        .update(projectMembers)
        .set({ role: request.body.role })
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target)));
      return { members: await listMembers(db, projectId) };
    },
  );

  app.delete(
    '/api/projects/:id/members/:userId',
    { schema: { tags, params: memberParams } },
    async (request, reply) => {
      const db = requireDb(ctx);
      const { id: projectId, userId: target } = request.params;
      const me = authOf(request).userId;
      // A member may leave; removing someone else needs the owner.
      await requireProject(db, projectId, me, target === me ? 'read' : 'manage');
      const [row] = await db
        .select({ role: projectMembers.role })
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target)));
      if (!row) throw new AppError('E_NOT_FOUND', 'This person is not a member of the project.');
      if (row.role === 'owner') {
        throw new AppError('E_FORBIDDEN_ROLE', "The owner can't be removed from the project.");
      }
      await db
        .delete(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target)));
      return reply.code(204).send();
    },
  );
};
