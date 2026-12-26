import { withTenant } from '@systemcraft/db';
import {
  aiProviderIdSchema,
  aiProviderStateSchema,
  idSchema,
  providerKeyResultSchema,
  saveProviderKeyRequestSchema,
  setAiProviderRequestSchema,
} from '@systemcraft/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { audit, requireWorkspace } from '../identity/index.js';
import type { ProviderKeys } from './credentials.js';

// CONTRACTS §12.5 "AI provider keys" (KEY-02, as built under D-50): keys are write-only, and the provider type
// alone picks the endpoint, so no request carries an address. Owners and admins manage keys (the `settings`
// workspace action); every member reads the active provider and whether AI is available.

const workspaceParams = z.strictObject({ id: idSchema('wsp') });
const keyParams = z.strictObject({ id: idSchema('wsp'), provider: aiProviderIdSchema });

export const providerRoutes: FastifyPluginAsyncZod<{
  ctx: ModuleContext;
  keys: ProviderKeys;
}> = async (app, { ctx, keys }) => {
  const tags = ['ai-provider'];
  const db = () => requireDb(ctx);

  app.get(
    '/api/workspaces/:id/ai-provider',
    { schema: { tags, params: workspaceParams, response: { 200: aiProviderStateSchema } } },
    async (request) => {
      const c = ctxOf(request);
      return withTenant(db(), request.params.id, async (tx) => {
        const { role } = await requireWorkspace(tx, c, request.params.id, 'read');
        return keys.state(tx, request.params.id, role);
      });
    },
  );

  app.put(
    '/api/workspaces/:id/ai-provider/keys/:provider',
    {
      schema: {
        tags,
        params: keyParams,
        body: saveProviderKeyRequestSchema,
        response: { 200: providerKeyResultSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const { id, provider } = request.params;
      const { role } = await withTenant(db(), id, (tx) => requireWorkspace(tx, c, id, 'settings'));
      const saved = await keys.save({
        workspaceId: id,
        userId: c.actor.userId,
        provider,
        apiKey: request.body.apiKey,
        test: request.body.test,
        after: (tx, row) =>
          audit(tx, {
            workspaceId: id,
            actorUserId: c.actor.userId,
            action: 'ai_provider.key_saved',
            targetType: 'ai_provider',
            targetId: row.id,
            details: { provider, last4: row.last4, tested: request.body.test !== false },
          }),
      });
      const state = await withTenant(db(), id, (tx) => keys.state(tx, id, role));
      return { key: keys.summaryOf(saved.row), check: saved.check, state };
    },
  );

  app.post(
    '/api/workspaces/:id/ai-provider/keys/:provider/check',
    { schema: { tags, params: keyParams, response: { 200: providerKeyResultSchema } } },
    async (request) => {
      const c = ctxOf(request);
      const { id, provider } = request.params;
      const { role } = await withTenant(db(), id, (tx) => requireWorkspace(tx, c, id, 'settings'));
      const checked = await keys.recheck({
        workspaceId: id,
        userId: c.actor.userId,
        provider,
        after: (tx, row) =>
          audit(tx, {
            workspaceId: id,
            actorUserId: c.actor.userId,
            action: 'ai_provider.key_checked',
            targetType: 'ai_provider',
            targetId: row.id,
            details: { provider, last4: row.last4, status: row.status },
          }),
      });
      const state = await withTenant(db(), id, (tx) => keys.state(tx, id, role));
      return { key: keys.summaryOf(checked.row), check: checked.check, state };
    },
  );

  app.delete(
    '/api/workspaces/:id/ai-provider/keys/:provider',
    { schema: { tags, params: keyParams, response: { 204: z.null() } } },
    async (request, reply) => {
      const c = ctxOf(request);
      const { id, provider } = request.params;
      await withTenant(db(), id, async (tx) => {
        await requireWorkspace(tx, c, id, 'settings');
        const gone = await keys.remove(tx, id, provider);
        await audit(tx, {
          workspaceId: id,
          actorUserId: c.actor.userId,
          action: 'ai_provider.key_removed',
          targetType: 'ai_provider',
          targetId: gone.id,
          details: { provider, last4: gone.last4 },
        });
      });
      return reply.code(204).send(null);
    },
  );

  app.put(
    '/api/workspaces/:id/ai-provider',
    {
      schema: {
        tags,
        params: workspaceParams,
        body: setAiProviderRequestSchema,
        response: { 200: aiProviderStateSchema },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      const { id } = request.params;
      return withTenant(db(), id, async (tx) => {
        const { role } = await requireWorkspace(tx, c, id, 'settings');
        await keys.setActive(tx, id, request.body.active);
        await audit(tx, {
          workspaceId: id,
          actorUserId: c.actor.userId,
          action: 'ai_provider.activated',
          targetType: 'ai_provider',
          targetId: id,
          details: { active: request.body.active },
        });
        return keys.state(tx, id, role);
      });
    },
  );
};
