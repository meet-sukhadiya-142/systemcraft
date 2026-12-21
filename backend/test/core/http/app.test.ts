import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CatalogResponse,
  ErrorEnvelope,
  MetaResponse,
  PreviewBundle,
  ReadyResponse,
  ReferenceResponse,
  canonicalJson,
  sha256Hex,
} from '@systemcraft/domain';
import { ENGINE_VERSION } from '../../../src/core/compute/engine.js';
import { readManifest } from '../../../src/core/config/bundles.js';
import { PATHS } from '../../../src/core/config/paths.js';
import { CONTENT_SECURITY_POLICY } from '../../../src/core/security/headers.js';
import { buildTestApp, login, type TestApp, type TestAppOptions } from '../../support/app.js';
import { FIXTURE_CARD, FIXTURE_SNAPSHOT_ID } from '../../support/bundles.js';
import { i1 } from '../../support/http.js';

const WEB_FIXTURE = fileURLToPath(new URL('../../fixtures/web', import.meta.url));

let current: TestApp | undefined;

async function start(options?: TestAppOptions): Promise<TestApp> {
  current = await buildTestApp(options);
  return current;
}

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

describe('public endpoints', () => {
  it('answers /healthz without a session', async () => {
    const { app } = await start();
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('names every failing readiness check with 503', async () => {
    const { app } = await start();
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    const body = ReadyResponse.parse(response.json());
    expect(body.status).toBe('not_ready');
    expect(body.checks.db).toBe('database unreachable');
  });

  it('serves /api/meta with the manifest versions and no gateway field', async () => {
    const { app, bundles } = await start();
    const response = await app.inject({ method: 'GET', url: '/api/meta' });
    expect(response.statusCode).toBe(200);
    const meta = MetaResponse.parse(response.json());
    expect(meta.versions).toEqual({
      engine: bundles.manifest.engine,
      catalog: bundles.manifest.catalog,
      pricingSnapshot: bundles.manifest.pricingSnapshot,
      assumptions: bundles.manifest.assumptions,
      knowledge: bundles.manifest.knowledge,
      prompts: bundles.manifest.prompts,
    });
    expect(meta.digests).toEqual(bundles.manifest.digests);
    expect(response.body).not.toMatch(/gateway|LLM_|MODEL_ROUTES|apiKey|baseUrl|EXTRA_CA/i);
  });

  it('C1.2: /api/meta reports simulated AI and the versions the committed manifest pins', async () => {
    const { app } = await start();
    const meta = MetaResponse.parse((await app.inject({ method: 'GET', url: '/api/meta' })).json());
    expect(meta).toMatchObject({ aiMode: 'simulated', routesVerified: null });
    // Module 01's stand-ins: the fixture engine, the stub catalog and snapshot, no knowledge cards and no prompts yet.
    expect(meta.versions).toMatchObject({
      engine: ENGINE_VERSION,
      pricingSnapshot: 'org-chart-2026-12-18',
      knowledge: 'kn-stub-empty',
      prompts: 'prompts-none',
    });
    expect({ ...meta.versions, digests: meta.digests }).toEqual(await readManifest(PATHS.manifest));
  });
});

describe('the request pipeline', () => {
  it('rejects a protected route without a session with the error envelope', async () => {
    const { app } = await start();
    const response = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(response.statusCode).toBe(401);
    const envelope = ErrorEnvelope.parse(response.json());
    expect(envelope.code).toBe('E_UNAUTHENTICATED');
  });

  it('tags every response with a request ID and the security headers', async () => {
    const { app } = await start();
    const response = await app.inject({ method: 'GET', url: '/api/meta' });
    expect(response.headers['x-request-id']).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(response.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('adds HSTS on hosted environments', async () => {
    const { app } = await start({ config: { secureTransport: true } });
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.headers['strict-transport-security']).toBe('max-age=31536000');
  });

  it('rejects a body over 1 MB with 413 E_PAYLOAD_TOO_LARGE', async () => {
    const { app } = await start();
    const cookie = await login(app);
    const payload = JSON.stringify({ name: 'x'.repeat(1024 * 1024 + 1 - 11) });
    expect(Buffer.byteLength(payload)).toBe(1024 * 1024 + 1);
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie, 'content-type': 'application/json' },
      payload,
    });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ code: 'E_PAYLOAD_TOO_LARGE' });
  });

  it('answers an unknown API path with 404 E_NOT_FOUND', async () => {
    const { app } = await start();
    const cookie = await login(app);
    const response = await app.inject({
      method: 'GET',
      url: '/api/nothing-here',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'E_NOT_FOUND' });
  });

  it('answers a bad query parameter with 400 E_BAD_REQUEST naming the field', async () => {
    const { app } = await start();
    const cookie = await login(app);
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects?limit=0',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(400);
    expect(ErrorEnvelope.parse(response.json())).toMatchObject({
      code: 'E_BAD_REQUEST',
      details: [{ field: '/limit' }],
    });
  });

  it('answers a malformed path ID like an unknown one, with 404 E_NOT_FOUND', async () => {
    const { app } = await start();
    const cookie = await login(app);
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects/not-a-project-id',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(404);
    expect(ErrorEnvelope.parse(response.json()).code).toBe('E_NOT_FOUND');
  });

  it('rejects a text/plain body with 400 E_BAD_REQUEST', async () => {
    const { app } = await start();
    const cookie = await login(app);
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie, 'content-type': 'text/plain' },
      payload: 'name=Plain',
    });
    expect(response.statusCode).toBe(400);
    expect(ErrorEnvelope.parse(response.json()).code).toBe('E_BAD_REQUEST');
  });

  it('answers 503 E_UNAVAILABLE when the database is unreachable', async () => {
    const { app } = await start({
      config: { databaseUrl: 'postgres://unused@127.0.0.1:1/unused' },
    });
    const cookie = await login(app);
    const response = await app.inject({ method: 'GET', url: '/api/projects', headers: { cookie } });
    expect(response.statusCode).toBe(503);
    expect(ErrorEnvelope.parse(response.json()).code).toBe('E_UNAVAILABLE');
  });

  it('limits the API to 300 requests a minute per caller', async () => {
    const { app } = await start();
    for (let request = 0; request < 300; request += 1) {
      expect((await app.inject({ method: 'GET', url: '/api/meta' })).statusCode).toBe(200);
    }
    const limited = await app.inject({ method: 'GET', url: '/api/meta' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'E_RATE_LIMITED' });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});

describe('catalog routes', () => {
  it('C1.3: serves the Stage 1 fixture catalog, 13 P0 fixture variants one per family, with ETag = digest of its body', async () => {
    const { app, bundles } = await start();
    const cookie = await login(app);
    const response = await app.inject({ method: 'GET', url: '/api/catalog', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const catalog = CatalogResponse.parse(response.json());
    expect(catalog.digest).toBe(bundles.bundles.catalog.digest);
    expect(response.headers.etag).toBe(`"${sha256Hex(canonicalJson(response.json()))}"`);
    expect(catalog.families).toHaveLength(13);
    expect(catalog.variants).toHaveLength(13);
    expect(catalog.variants.map((variant) => variant.family).sort()).toEqual(
      catalog.families.map((family) => family.id).sort(),
    );
    // Labelled stub data (CONTRACTS §3.2 "Fixture entries"); none is selectable before D2's prices and family cards.
    for (const variant of catalog.variants) {
      expect(variant, variant.id).toMatchObject({
        priority: 'P0',
        fixture: true,
        selectable: false,
      });
    }
    // The Stage 1 fixture snapshot has no prices, so no palette row is priced, and none is zero (G7).
    expect(catalog.palettePrices.length).toBeGreaterThan(0);
    expect(catalog.palettePrices.every((row) => row.monthlyMicroUsd === null)).toBe(true);
    const cached = await app.inject({
      method: 'GET',
      url: '/api/catalog',
      headers: { cookie, 'if-none-match': String(response.headers.etag) },
    });
    expect(cached.statusCode).toBe(304);
  });

  // The labelled fixture bundles: the Stage 1 fixture catalog has no selectable variant to show the flag on.
  it('serves the catalog with ETag = digest of its body and answers If-None-Match with 304', async () => {
    const { app, bundles } = await start({ fixtures: true });
    const cookie = await login(app);
    const response = await app.inject({ method: 'GET', url: '/api/catalog', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const catalog = CatalogResponse.parse(response.json());
    expect(catalog.digest).toBe(bundles.bundles.catalog.digest);
    expect(catalog.variants.map((variant) => [variant.id, variant.selectable])).toEqual([
      ['compute.fixtureA', true],
      ['compute.fixtureB', false],
    ]);
    // The body adds palette prices and selectability, which the catalog digest doesn't cover (§2 Caching).
    expect(response.headers.etag).toBe(`"${sha256Hex(canonicalJson(response.json()))}"`);
    const cached = await app.inject({
      method: 'GET',
      url: '/api/catalog',
      headers: { cookie, 'if-none-match': `W/"other", ${String(response.headers.etag)}` },
    });
    expect(cached.statusCode).toBe(304);
    expect(cached.body).toBe('');
  });

  it('serves pricing for the loaded snapshot only', async () => {
    const { app, bundles } = await start();
    const cookie = await login(app);
    const ok = await app.inject({
      method: 'GET',
      url: `/api/pricing/${bundles.bundles.pricing.snapshotId}`,
      headers: { cookie },
    });
    expect(ok.statusCode).toBe(200);
    const missing = await app.inject({
      method: 'GET',
      url: '/api/pricing/other-snapshot',
      headers: { cookie },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('serves the reference and the preview bundle from the repository bundles', async () => {
    const { app, bundles } = await start();
    const cookie = await login(app);
    const reference = ReferenceResponse.parse(
      (await app.inject({ method: 'GET', url: '/api/reference', headers: { cookie } })).json(),
    );
    const { catalog, pricing, assumptions } = bundles.bundles;
    expect(reference).toEqual({
      formulas: [],
      assumptions: assumptions.entries,
      capacity: catalog.capacity,
      latency: catalog.latency,
      pricing: { snapshotId: pricing.snapshotId, retrievedAt: pricing.retrievedAt, entries: 0 },
    });
    const preview = PreviewBundle.parse(
      (await app.inject({ method: 'GET', url: '/api/preview-bundle', headers: { cookie } })).json(),
    );
    expect(preview.digest).toBe(bundles.previewBundle.digest);
    expect({
      catalog: preview.bundles.catalog.digest,
      pricing: preview.bundles.pricing.digest,
      assumptions: preview.bundles.assumptions.digest,
      knowledge: preview.knowledge.digest,
    }).toEqual(bundles.manifest.digests);
  });

  // The labelled fixture bundles: the knowledge stand-in has no card until module 10 delivers them (KNW-02).
  it('serves the reference, knowledge cards and the preview bundle', async () => {
    const { app, bundles } = await start({ fixtures: true });
    const cookie = await login(app);
    const reference = await app.inject({
      method: 'GET',
      url: '/api/reference',
      headers: { cookie },
    });
    expect(ReferenceResponse.parse(reference.json()).pricing.snapshotId).toBe(FIXTURE_SNAPSHOT_ID);
    const card = await app.inject({
      method: 'GET',
      url: `/api/knowledge/cards/${FIXTURE_CARD.cardId}`,
      headers: { cookie },
    });
    expect(card.json()).toEqual(FIXTURE_CARD);
    const unknown = await app.inject({
      method: 'GET',
      url: '/api/knowledge/cards/card.unknown',
      headers: { cookie },
    });
    expect(unknown.statusCode).toBe(404);
    const preview = await app.inject({
      method: 'GET',
      url: '/api/preview-bundle',
      headers: { cookie },
    });
    expect(PreviewBundle.parse(preview.json()).digest).toBe(bundles.previewBundle.digest);
    expect(preview.headers.etag).toBe(`"${bundles.previewBundle.digest}"`);
  });
});

describe('engine runs', () => {
  it('refuses a what-if run with 422 E_VALIDATION on /scenario/kind before any lookup or evaluation (until SCN-08)', async () => {
    // No database is reachable here, so any lookup would answer 503 instead.
    const { app, compute } = await start();
    const cookie = await login(app);
    for (const patch of [{ op: 'cold_cache', nodeId: 'cache' }, { op: 'az_loss' }]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/engine/runs',
        headers: { cookie },
        payload: {
          projectId: 'prj_aaaaaaaaaaaaaaaa',
          doc: i1(),
          scenario: { kind: 'whatif', patch },
        },
      });
      expect(response.statusCode, response.body).toBe(422);
      expect(ErrorEnvelope.parse(response.json())).toMatchObject({
        code: 'E_VALIDATION',
        details: [{ field: '/scenario/kind' }],
      });
    }
    expect(compute.evaluations).toBe(0);
  });
});

describe('static SPA and API docs', () => {
  it('falls back to index.html for client routes but not for /api', async () => {
    const { app } = await start({ webDist: WEB_FIXTURE });
    const page = await app.inject({ method: 'GET', url: '/projects/prj_123' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.headers['cache-control']).toBe('no-cache');
    const asset = await app.inject({ method: 'GET', url: '/assets/app-fixture.js' });
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const api = await app.inject({ method: 'GET', url: '/api/unknown' });
    expect(api.statusCode).toBe(401);
  });

  it('serves /docs only when API docs are enabled', async () => {
    const disabled = await start();
    expect((await disabled.app.inject({ method: 'GET', url: '/docs' })).statusCode).toBe(404);
    await disabled.app.close();
    const enabled = await start({ config: { apiDocs: true } });
    const docs = await enabled.app.inject({ method: 'GET', url: '/docs/json' });
    expect(docs.statusCode).toBe(200);
    expect(docs.json()).toMatchObject({ openapi: '3.1.0', info: { title: 'SystemCraft API' } });
  });

  it('documents the public routes without the session requirement', async () => {
    const { app } = await start({ config: { apiDocs: true } });
    const docs = await app.inject({ method: 'GET', url: '/docs/json' });
    const { paths } = docs.json<{
      paths: Record<string, Record<string, { security?: unknown[] }>>;
    }>();
    expect(paths['/api/session']?.['post']?.security).toEqual([]);
    expect(paths['/api/meta']?.['get']?.security).toEqual([]);
    expect(paths['/healthz']?.['get']?.security).toEqual([]);
    expect(paths['/readyz']?.['get']?.security).toEqual([]);
    expect(paths['/api/projects']?.['get']?.security).toBeUndefined();
  });
});
