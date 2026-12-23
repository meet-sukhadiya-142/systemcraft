import {
  effectiveSettingsResponseSchema,
  idSchema,
  patchSettingsRequestSchema,
} from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { requireWorkspace } from '#modules/identity/index.js';
import { type SettingsService, visibleTo } from './settings.js';

const params = z.strictObject({ id: idSchema('wsp') });

// Module 07 §2.9: a workspace's effective settings (any member) and its workspace-tier writes (owners and
// admins). Platform writes and the admin console are the extended release (ADM-03, ADM-07).
export const settingsRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  settings: SettingsService;
}> = async (app, { ctx, settings }) => {
  const tags = ['settings'];
  const response = { 200: effectiveSettingsResponseSchema };

  app.get(
    '/api/workspaces/:id/settings',
    { schema: { tags, params, response } },
    async (request) => {
      await requireWorkspace(requireDb(ctx), ctxOf(request), request.params.id, 'read');
      return visibleTo(await settings.effective(request.params.id));
    },
  );

  app.patch(
    '/api/workspaces/:id/settings',
    { schema: { tags, params, body: patchSettingsRequestSchema, response } },
    async (request) => {
      const c = ctxOf(request);
      await requireWorkspace(requireDb(ctx), c, request.params.id, 'settings');
      await settings.writeWorkspace({
        workspaceId: request.params.id,
        patch: request.body.patch,
        actorUserId: c.actor.userId,
        reason: request.body.reason,
      });
      return visibleTo(await settings.effective(request.params.id));
    },
  );
};
