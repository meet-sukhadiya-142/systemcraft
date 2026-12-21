import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { MetaResponse } from '@systemcraft/domain';
import type { BuildInfo } from '../build-info.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { AppConfig } from '../config/env.js';
import { errorResponses } from './route-helpers.js';

// CONTRACTS §5.2 GET /api/meta: environment, build and pinned versions. Built from an allow-list, so it never carries
// gateway URLs, keys, CA paths or model routes, whatever the configuration holds.

export type MetaRouteOptions = { config: AppConfig; bundles: VerifiedBundles; build: BuildInfo };

export function metaOf(options: MetaRouteOptions): MetaResponse {
  const { config, bundles, build } = options;
  const { catalog, pricing, assumptions } = bundles.bundles;
  return {
    appEnv: config.appEnv,
    role: config.role,
    aiMode: config.aiMode,
    reviewAutoRun: config.reviewAutoRun,
    // null in simulated mode; in live mode false until model discovery (module 09) has succeeded.
    routesVerified: config.aiMode === 'live' ? false : null,
    build: { sha: build.sha, builtAt: build.builtAt },
    versions: {
      engine: bundles.engineVersion,
      catalog: catalog.version,
      pricingSnapshot: pricing.snapshotId,
      assumptions: assumptions.version,
      knowledge: bundles.knowledge.version,
      prompts: bundles.prompts.version,
    },
    digests: {
      catalog: catalog.digest,
      pricing: pricing.digest,
      assumptions: assumptions.digest,
      knowledge: bundles.knowledge.subset.digest,
    },
  };
}

export const metaRoutes: FastifyPluginAsyncZod<MetaRouteOptions> = async (app, options) => {
  app.get(
    '/api/meta',
    {
      config: { public: true },
      schema: {
        tags: ['meta'],
        summary: 'Environment, build and bundle versions',
        security: [],
        response: { 200: MetaResponse, ...errorResponses },
      },
    },
    async () => metaOf(options),
  );
};
