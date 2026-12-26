import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { createProviderKeys, type ProviderKeys, type ProviderKeysOptions } from './credentials.js';
import { providerRoutes } from './routes.js';

export {
  createProviderKeys,
  type JobTransport,
  type KeyPin,
  type ProviderKeys,
  type ProviderKeysOptions,
} from './credentials.js';
export { openKey, sealKey } from './seal.js';

/**
 * Workspace AI provider keys (module 09 KEY-02 to KEY-04, D-44 as built under D-50): owners and admins store a
 * Crest or OpenAI key for their workspace; the job runner pins it at admission and opens it for each call.
 */
export async function providers(
  app: FastifyInstance,
  ctx: ModuleContext,
  options: ProviderKeysOptions = {},
): Promise<ProviderKeys> {
  const keys = createProviderKeys(ctx, options);
  await app.register(providerRoutes, { ctx, keys });
  return keys;
}
