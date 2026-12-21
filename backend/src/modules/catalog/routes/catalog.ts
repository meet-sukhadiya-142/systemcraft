import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  AppError,
  CapacityResponse,
  Card,
  CardParams,
  CatalogResponse,
  LatencyResponse,
  PreviewBundle,
  PricingParams,
  PricingResponse,
  ReferenceResponse,
  canonicalJson,
  sha256Hex,
} from '@systemcraft/domain';
import type { VerifiedBundles } from '../../../core/config/bundles.js';
import {
  NotModified,
  errorResponses,
  isNotModified,
  lazy,
} from '../../../core/http/route-helpers.js';

// CONTRACTS §5.3: read-only views of the verified bundles. Each carries ETag = the digest of the bundle it comes from
// and answers 304 to a current copy. The reference view combines several bundles, so its tag is the digest of the
// manifest; the catalog view adds palette prices and `selectable`, which no bundle digest covers, so its tag is the
// digest of its own canonical body (§2 Caching, errata 2026-12-21).

export type CatalogRouteOptions = { bundles: VerifiedBundles };

function catalogView(loaded: VerifiedBundles): CatalogResponse {
  const { catalog } = loaded.bundles;
  return {
    version: catalog.version,
    digest: catalog.digest,
    families: catalog.families,
    variants: catalog.variants.map((variant) => ({
      ...variant,
      selectable: loaded.selectable.has(variant.id),
    })),
    tiers: catalog.tiers,
    palettePrices: loaded.palettePrices,
    swapMatrix: catalog.swapMatrix,
    edgeRules: catalog.edgeRules,
    moves: catalog.moves,
  };
}

function referenceView(loaded: VerifiedBundles): ReferenceResponse {
  const { catalog, pricing, assumptions } = loaded.bundles;
  return {
    formulas: loaded.formulas,
    assumptions: assumptions.entries,
    capacity: catalog.capacity,
    latency: catalog.latency,
    pricing: {
      snapshotId: pricing.snapshotId,
      retrievedAt: pricing.retrievedAt,
      entries: pricing.prices.length,
    },
  };
}

const cached = { tags: ['catalog'] } as const;

export const catalogRoutes: FastifyPluginAsyncZod<CatalogRouteOptions> = async (
  app,
  { bundles },
) => {
  const catalog = lazy(() => catalogView(bundles));
  const catalogTag = lazy(() => sha256Hex(canonicalJson(catalog())));
  const reference = lazy(() => referenceView(bundles));
  const referenceDigest = lazy(() => sha256Hex(canonicalJson(bundles.manifest)));
  const cards = lazy(() => new Map(bundles.knowledge.cards.map((card) => [card.cardId, card])));

  app.get(
    '/api/catalog',
    {
      schema: {
        ...cached,
        summary: 'Families, variants, tiers, palette prices and edge rules',
        response: { 200: CatalogResponse, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (isNotModified(request, reply, catalogTag())) {
        return reply.code(304).send(null);
      }
      return catalog();
    },
  );

  app.get(
    '/api/catalog/capacity',
    {
      schema: {
        ...cached,
        summary: 'Capacity entries',
        response: { 200: CapacityResponse, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { catalog: bundle } = bundles.bundles;
      if (isNotModified(request, reply, bundle.digest)) {
        return reply.code(304).send(null);
      }
      return { version: bundle.version, entries: bundle.capacity };
    },
  );

  app.get(
    '/api/catalog/latency',
    {
      schema: {
        ...cached,
        summary: 'Latency entries',
        response: { 200: LatencyResponse, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { catalog: bundle } = bundles.bundles;
      if (isNotModified(request, reply, bundle.digest)) {
        return reply.code(304).send(null);
      }
      return { version: bundle.version, entries: bundle.latency };
    },
  );

  app.get(
    '/api/pricing/:snapshotId',
    {
      schema: {
        ...cached,
        summary: 'A pricing snapshot in this build',
        params: PricingParams,
        response: { 200: PricingResponse, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { pricing } = bundles.bundles;
      if (request.params.snapshotId !== pricing.snapshotId) {
        throw new AppError('E_NOT_FOUND', 'Pricing snapshot not found');
      }
      if (isNotModified(request, reply, pricing.digest)) {
        return reply.code(304).send(null);
      }
      return pricing;
    },
  );

  app.get(
    '/api/reference',
    {
      schema: {
        ...cached,
        summary: 'Formulas, assumptions and registries for the reference page',
        response: { 200: ReferenceResponse, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (isNotModified(request, reply, referenceDigest())) {
        return reply.code(304).send(null);
      }
      return reference();
    },
  );

  app.get(
    '/api/knowledge/cards/:id',
    {
      schema: {
        tags: ['knowledge'],
        summary: 'A component or pattern card',
        params: CardParams,
        response: { 200: Card, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      const card = cards().get(request.params.id);
      if (card === undefined) {
        throw new AppError('E_NOT_FOUND', 'Card not found');
      }
      if (isNotModified(request, reply, bundles.knowledge.subset.digest)) {
        return reply.code(304).send(null);
      }
      return card;
    },
  );

  app.get(
    '/api/preview-bundle',
    {
      schema: {
        ...cached,
        summary: "The preview worker's bundle, versioned as one unit",
        response: { 200: PreviewBundle, 304: NotModified, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (isNotModified(request, reply, bundles.previewBundle.digest)) {
        return reply.code(304).send(null);
      }
      return bundles.previewBundle;
    },
  );
};
