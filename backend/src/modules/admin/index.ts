import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { settingsRoutes } from './routes.js';
import type { SettingsService } from './settings.js';

export { CACHE_MS, createSettings, type SettingsService, STALE_MS } from './settings.js';

/**
 * Settings and administration (module 07, core part ADM-01/ADM-02): the settings resolver every request and
 * job reads, and the workspace settings routes. Listens for other processes' changes while it runs.
 */
export async function admin(
  app: FastifyInstance,
  ctx: ModuleContext,
  settings: SettingsService,
): Promise<void> {
  await app.register(settingsRoutes, { ctx, settings });
  app.addHook('onReady', () => settings.listen());
  app.addHook('onClose', () => settings.close());
}
