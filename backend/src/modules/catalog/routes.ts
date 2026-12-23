import { createHash } from 'node:crypto';
import {
  AppError,
  capacityResponseSchema,
  catalogResponseSchema,
  latencyResponseSchema,
  pricedSnapshotSchema,
  previewBundleSchema,
  referenceResponseSchema,
} from '@systemcraft/domain';
import { catalogResponse } from '@systemcraft/catalog';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { VerifiedBundles } from '#core/config/bundles.js';
import type { ModuleContext } from '#core/http/context.js';
import { REFERENCE_FORMULAS } from './formulas.js';

// CONTRACTS §5.3: catalog, registries, pricing snapshot, reference and the preview bundle. Every body is
// built once at startup from the verified bundles, and each carries an ETag. The catalog, registry and
// reference bodies mix several bundles (the palette shows prices), so their tag is the SHA-256 of the
// exact body served: a price-only change still changes the catalog's tag.

/** Sends 304 when the client already holds this version; otherwise sets the validators. */
function notModified(request: FastifyRequest, reply: FastifyReply, digest: string): boolean {
  const etag = `"${digest}"`;
  reply.header('etag', etag).header('cache-control', 'private, no-cache');
  const held = request.headers['if-none-match'];
  if (held && held.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag)) {
    void reply.code(304).send();
    return true;
  }
  return false;
}

const bodyDigest = (body: unknown): string =>
  createHash('sha256').update(JSON.stringify(body)).digest('hex');

/** The bodies the registry routes serve and their tags, built once from the verified bundles. */
export function catalogBodies(verified: VerifiedBundles) {
  const loaded = verified.catalog;
  const { catalog, pricing, assumptions } = loaded.bundles;
  const catalogBody = catalogResponse(loaded);
  const capacityBody = { version: catalog.version, entries: catalog.capacity };
  const latencyBody = { version: catalog.version, entries: catalog.latency };
  const referenceBody = {
    formulas: REFERENCE_FORMULAS,
    assumptions: assumptions.entries,
    capacity: catalog.capacity,
    latency: catalog.latency,
    pricing: {
      snapshotId: pricing.snapshotId,
      retrievedAt: pricing.retrievedAt,
      entries: pricing.prices.length,
    },
  };
  return {
    catalogBody,
    capacityBody,
    latencyBody,
    referenceBody,
    digests: {
      catalog: bodyDigest(catalogBody),
      capacity: bodyDigest(capacityBody),
      latency: bodyDigest(latencyBody),
      reference: bodyDigest(referenceBody),
    },
  };
}

export const catalogRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (
  app,
  { ctx },
) => {
  const { pricing } = ctx.bundles.catalog.bundles;
  const previewBody = {
    version: `pb-${ctx.bundles.previewDigest.slice(0, 12)}`,
    digest: ctx.bundles.previewDigest,
    bundles: ctx.bundles.catalog.bundles,
    knowledge: {},
  };
  const { catalogBody, capacityBody, latencyBody, referenceBody, digests } = catalogBodies(
    ctx.bundles,
  );
  const tags = ['catalog'];

  app.get(
    '/api/catalog',
    { schema: { tags, response: { 200: catalogResponseSchema } } },
    async (request, reply) => (notModified(request, reply, digests.catalog) ? reply : catalogBody),
  );

  app.get(
    '/api/catalog/capacity',
    { schema: { tags, response: { 200: capacityResponseSchema } } },
    async (request, reply) =>
      notModified(request, reply, digests.capacity) ? reply : capacityBody,
  );

  app.get(
    '/api/catalog/latency',
    { schema: { tags, response: { 200: latencyResponseSchema } } },
    async (request, reply) => (notModified(request, reply, digests.latency) ? reply : latencyBody),
  );

  app.get(
    '/api/pricing/:snapshotId',
    {
      schema: {
        tags,
        params: z.strictObject({ snapshotId: z.string().max(100) }),
        response: { 200: pricedSnapshotSchema },
      },
    },
    async (request, reply) => {
      if (request.params.snapshotId !== pricing.snapshotId) {
        throw new AppError('E_NOT_FOUND', `No pricing snapshot "${request.params.snapshotId}".`);
      }
      return notModified(request, reply, pricing.digest) ? reply : pricing;
    },
  );

  app.get(
    '/api/reference',
    { schema: { tags, response: { 200: referenceResponseSchema } } },
    async (request, reply) =>
      notModified(request, reply, digests.reference) ? reply : referenceBody,
  );

  app.get(
    '/api/preview-bundle',
    { schema: { tags, response: { 200: previewBundleSchema } } },
    async (request, reply) =>
      notModified(request, reply, previewBody.digest) ? reply : previewBody,
  );
};
