import { withTenant } from '@systemcraft/db';
import {
  AppError,
  createInvitationRequestSchema,
  createInvitationResponseSchema,
  createWorkspaceRequestSchema,
  deleteWorkspaceRequestSchema,
  deleteWorkspaceResponseSchema,
  idSchema,
  invitationPreviewSchema,
  listAuditResponseSchema,
  listInvitationsResponseSchema,
  listWorkspaceMembersResponseSchema,
  listWorkspacesResponseSchema,
  type MembershipEvent,
  renameWorkspaceRequestSchema,
  updateWorkspaceMemberRequestSchema,
  workspaceSchema,
} from '@systemcraft/domain';
import { schema } from '@systemcraft/db';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { rateLimited } from '#core/security/rate-limit.js';
import { requireWorkspace } from '../access.js';
import { audit, listAudit } from '../audit.js';
import { deleteWorkspace, moveSessionsOut, workspaceEvents } from '../delete-workspace.js';
import {
  createInvitation,
  INVITATION_TOKEN_OK,
  invalidInvitation,
  listInvitations,
  previewInvitation,
  revokeInvitation,
} from '../invitations.js';
import {
  changeRole,
  createWorkspace,
  listMemberWorkspaces,
  listMembers,
  membershipEvents,
  removeMember,
} from '../workspaces.js';

const { workspaces } = schema;

const workspaceParams = z.strictObject({ id: idSchema('wsp') });
const memberParams = z.strictObject({ id: idSchema('wsp'), userId: idSchema('usr') });

const workspaceOf = (row: typeof workspaces.$inferSelect) => ({
  workspaceId: row.id,
  name: row.name,
  kind: row.kind === 'demo' ? ('demo' as const) : ('standard' as const),
  createdAt: row.createdAt.toISOString(),
  isDefault: row.isDefault,
});

const publish = (event: MembershipEvent | null) => {
  if (event) membershipEvents.emit('membership', event);
};

// CONTRACTS §5.1 (was §11.2): workspaces, members, invitations and the audit list (IAM-04, IAM-05, IAM-09).
export const workspaceRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (
  app,
  { ctx },
) => {
  const tags = ['workspaces'];

  app.get(
    '/api/workspaces',
    { schema: { tags, response: { 200: listWorkspacesResponseSchema } } },
    async (request) => ({
      workspaces: await listMemberWorkspaces(requireDb(ctx), ctxOf(request).actor.userId),
    }),
  );

  app.post(
    '/api/workspaces',
    {
      schema: { tags, body: createWorkspaceRequestSchema, response: { 201: workspaceSchema } },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      if (c.actor.kind === 'guest') {
        throw new AppError('E_FORBIDDEN_ROLE', 'Judge access cannot create workspaces.');
      }
      const row = await requireDb(ctx).transaction(async (tx) => {
        const created = await createWorkspace(tx, {
          name: request.body.name,
          ownerId: c.actor.userId,
        });
        await audit(tx, {
          workspaceId: created.id,
          actorUserId: c.actor.userId,
          action: 'workspace.created',
          targetType: 'workspace',
          targetId: created.id,
        });
        return created;
      });
      return reply.code(201).send(workspaceOf(row));
    },
  );

  app.patch(
    '/api/workspaces/:id',
    {
      schema: {
        tags,
        params: workspaceParams,
        body: renameWorkspaceRequestSchema,
        response: { 200: workspaceSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      return requireDb(ctx).transaction(async (tx) => {
        const { workspace } = await requireWorkspace(tx, c, request.params.id, 'rename');
        const [row] = await tx
          .update(workspaces)
          .set({ name: request.body.name })
          .where(eq(workspaces.id, request.params.id))
          .returning();
        await audit(tx, {
          workspaceId: workspace.id,
          actorUserId: c.actor.userId,
          action: 'workspace.renamed',
          targetType: 'workspace',
          targetId: workspace.id,
          details: { from: workspace.name, to: request.body.name },
        });
        return workspaceOf(row!);
      });
    },
  );

  // ADM-04 (D-51): the owner deletes a workspace, typing its name; it is hidden at once.
  app.delete(
    '/api/workspaces/:id',
    {
      schema: {
        tags,
        params: workspaceParams,
        body: deleteWorkspaceRequestSchema,
        response: { 202: deleteWorkspaceResponseSchema },
      },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      const { id } = request.params;
      const deleted = await withTenant(requireDb(ctx), id, (tx) =>
        deleteWorkspace(tx, c, id, request.body.confirmName),
      );
      // After the commit: live streams of every member close, and the job runner cancels its jobs.
      for (const userId of deleted.memberIds) {
        publish({ type: 'member_removed', workspaceId: id, userId, role: null });
      }
      workspaceEvents.emit('deleted', { workspaceId: id });
      return reply
        .code(202)
        .send({ status: 'deleting', purgeAfter: deleted.purgeAfter.toISOString() });
    },
  );

  app.get(
    '/api/workspaces/:id/members',
    {
      schema: {
        tags,
        params: workspaceParams,
        response: { 200: listWorkspaceMembersResponseSchema },
      },
    },
    async (request) => {
      const db = requireDb(ctx);
      await requireWorkspace(db, ctxOf(request), request.params.id, 'read');
      return { members: await listMembers(db, request.params.id) };
    },
  );

  app.patch(
    '/api/workspaces/:id/members/:userId',
    {
      schema: {
        tags,
        params: memberParams,
        body: updateWorkspaceMemberRequestSchema,
        response: { 200: listWorkspaceMembersResponseSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const { id, userId } = request.params;
      const db = requireDb(ctx);
      const event = await db.transaction(async (tx) => {
        const { role } = await requireWorkspace(tx, c, id, 'manage_members');
        return changeRole(tx, c, role, id, userId, request.body.role);
      });
      publish(event);
      return { members: await listMembers(db, id) };
    },
  );

  app.delete(
    '/api/workspaces/:id/members/:userId',
    { schema: { tags, params: memberParams } },
    async (request, reply) => {
      const c = ctxOf(request);
      const { id, userId } = request.params;
      const self = userId === c.actor.userId;
      const event = await requireDb(ctx).transaction(async (tx) => {
        // A member may leave; removing someone else needs an owner or admin.
        const { role } = await requireWorkspace(tx, c, id, self ? 'read' : 'manage_members');
        if (self && c.actor.kind === 'guest') {
          throw new AppError('E_FORBIDDEN_ROLE', 'Judge access cannot leave the Judges workspace.');
        }
        const removed = await removeMember(tx, c, role, id, userId);
        // Leaving keeps you signed in, in another of your workspaces (ACC-02).
        if (self) await moveSessionsOut(tx, id, userId);
        return removed;
      });
      publish(event);
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/workspaces/:id/audit',
    {
      schema: {
        tags,
        params: workspaceParams,
        querystring: z.strictObject({
          cursor: z.string().max(200).optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        response: { 200: listAuditResponseSchema },
      },
    },
    async (request) => {
      const db = requireDb(ctx);
      await requireWorkspace(db, ctxOf(request), request.params.id, 'audit');
      return listAudit(db, request.params.id, request.query);
    },
  );

  // ── Invitations (IAM-05) ─────────────────────────────────────────────────────────────────────

  app.post(
    '/api/workspaces/:id/invitations',
    {
      schema: {
        tags,
        params: workspaceParams,
        body: createInvitationRequestSchema,
        response: { 201: createInvitationResponseSchema },
      },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      const workspaceId = request.params.id;
      const { role } = await requireWorkspace(requireDb(ctx), c, workspaceId, 'manage_members');
      // The tenant transaction lets a named project resolve only inside this workspace.
      const { invitation, token } = await withTenant(requireDb(ctx), workspaceId, (tx) =>
        createInvitation(tx, c, { workspaceId, role }, request.body),
      );
      // The token travels only in this response; the web app's origin is the request's (Caddy keeps Host).
      const url = `${request.protocol}://${request.host}/invite/${token}`;
      return reply.code(201).send({ invitation, url });
    },
  );

  app.get(
    '/api/workspaces/:id/invitations',
    {
      schema: { tags, params: workspaceParams, response: { 200: listInvitationsResponseSchema } },
    },
    async (request) => {
      const db = requireDb(ctx);
      await requireWorkspace(db, ctxOf(request), request.params.id, 'manage_members');
      return { invitations: await listInvitations(db, request.params.id) };
    },
  );

  app.delete(
    '/api/workspaces/:id/invitations/:invitationId',
    {
      schema: {
        tags,
        params: z.strictObject({ id: idSchema('wsp'), invitationId: idSchema('inv') }),
      },
    },
    async (request, reply) => {
      const c = ctxOf(request);
      await requireDb(ctx).transaction(async (tx) => {
        await requireWorkspace(tx, c, request.params.id, 'manage_members');
        await revokeInvitation(tx, c, request.params.id, request.params.invitationId);
      });
      return reply.code(204).send();
    },
  );

  // Public: the invitation page shows this before anyone signs in. Unusable tokens are rate-limited per IP.
  app.get(
    '/api/invitations/:token',
    {
      config: { public: true },
      schema: {
        tags,
        params: z.strictObject({ token: z.string().max(200) }),
        response: { 200: invitationPreviewSchema },
      },
    },
    async (request, reply) => {
      const key = `invite-ip:${request.ip}`;
      const retryAfter = ctx.limiters.login.retryAfter(key);
      if (retryAfter) {
        reply.header('retry-after', String(retryAfter));
        throw rateLimited(retryAfter);
      }
      try {
        if (!INVITATION_TOKEN_OK(request.params.token)) throw invalidInvitation();
        return await previewInvitation(requireDb(ctx), request.params.token);
      } catch (error) {
        if (error instanceof AppError && error.code === 'E_INVITE_INVALID')
          ctx.limiters.login.hit(key);
        throw error;
      }
    },
  );
};
