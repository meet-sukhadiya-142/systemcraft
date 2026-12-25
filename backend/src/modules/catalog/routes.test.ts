import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  catalogResponseSchema,
  errorEnvelopeSchema,
  previewBundleSchema,
  referenceResponseSchema,
} from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BundleError, loadPromptFiles, verifyBundles } from '#core/config/bundles.js';
import { paths } from '#core/config/paths.js';
import { catalogBodies } from './routes.js';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import { dbTestApp, signUp } from '#core/testing.js';

let app: FastifyInstance;
let cookie: string;
let close: (() => Promise<void>) | undefined;
// The catalog routes need a signed-in account, and accounts live in PostgreSQL.
const withDb = describe.skipIf(!testDatabaseUrl());
beforeAll(async () => {
  if (!testDatabaseUrl()) return;
  ({ app, close } = await dbTestApp());
  ({ cookie } = await signUp(app));
});
afterAll(async () => close?.());

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers: { cookie, ...headers } });

withDb('GET /api/catalog', () => {
  it('needs a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/catalog' });
    expect(response.statusCode).toBe(401);
  });

  it('returns the catalog with selectability and palette prices', async () => {
    const response = await get('/api/catalog');
    expect(response.statusCode).toBe(200);
    const body = catalogResponseSchema.parse(response.json());
    expect(response.headers.etag).toMatch(/^"[0-9a-f]{64}"$/);
    const variant = (id: string) => body.variants.find((v) => v.id === id);
    const price = (id: string) => body.palettePrices.find((p) => p.variant === id);
    expect(variant('rdbms.postgres')?.selectable).toBe(true);
    expect(variant('rdbms.postgres')?.unselectableReason).toBeUndefined();
    for (const v of body.variants) {
      expect(v.unselectableReason === undefined).toBe(v.selectable);
    }
    // D-47: every one of the 35 components is selectable.
    expect(body.variants.filter((v) => !v.selectable)).toEqual([]);
    expect(body.variantAliases.map((a) => a.from)).toContain('queue.sqsFifo');
    expect(price('rdbms.postgres')?.monthlyMicroUsd).toBe(94_900_000);
    expect(price('loadBalancer.alb')?.monthlyMicroUsd).toBe(45_630_000);
  });

  it('answers 304 for a matching If-None-Match, including weak and listed tags', async () => {
    const etag = (await get('/api/catalog')).headers.etag as string;
    for (const held of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const response = await get('/api/catalog', { 'if-none-match': held });
      expect(response.statusCode).toBe(304);
      expect(response.body).toBe('');
    }
    expect((await get('/api/catalog', { 'if-none-match': '"stale"' })).statusCode).toBe(200);
  });
});

describe('registry cache tags', () => {
  it('change with a price-only change, and only for the bodies that show prices', () => {
    const verified = verifyBundles(paths.bundlesManifest);
    const before = catalogBodies(verified).digests;
    const repriced = structuredClone(verified);
    const price = repriced.catalog.palettePrices.find((p) => p.variant === 'rdbms.postgres');
    if (!price) throw new Error('rdbms.postgres has no palette price');
    price.monthlyMicroUsd = (price.monthlyMicroUsd ?? 0) + 1_000_000;
    const after = catalogBodies(repriced).digests;
    expect(after.catalog).not.toBe(before.catalog);
    expect(after.capacity).toBe(before.capacity);
    expect(after.latency).toBe(before.latency);
  });
});

withDb('registries and reference', () => {
  it('serves capacity, latency and reference with tags that answer 304', async () => {
    for (const url of ['/api/catalog/capacity', '/api/catalog/latency', '/api/reference']) {
      const first = await get(url);
      expect(first.headers.etag).toMatch(/^"[0-9a-f]{64}"$/);
      const again = await get(url, { 'if-none-match': first.headers.etag as string });
      expect([url, again.statusCode]).toEqual([url, 304]);
    }
  });

  it('serves capacity and latency at the catalog version', async () => {
    const capacity = (await get('/api/catalog/capacity')).json();
    const latency = (await get('/api/catalog/latency')).json();
    expect(capacity.version).toBe('cat-2026-12-24');
    expect(capacity.entries.length).toBeGreaterThan(10);
    expect(latency.version).toBe('cat-2026-12-24');
    expect(latency.entries.length).toBeGreaterThan(10);
  });

  it('serves the reference page data', async () => {
    const body = referenceResponseSchema.parse((await get('/api/reference')).json());
    expect(body.pricing.snapshotId).toBe('org-chart-2026-12-18');
    expect(body.formulas.map((f) => f.formulaId)).toContain('latency.erlangC');
  });
});

withDb('GET /api/pricing/:snapshotId', () => {
  it('returns the active snapshot with its digest', async () => {
    const response = await get('/api/pricing/org-chart-2026-12-18');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(response.headers.etag).toBe(`"${body.digest}"`);
    expect(
      body.prices.find((p: { priceId: string }) => p.priceId === 'chart.apigw').tiers,
    ).toHaveLength(2);
  });

  it('answers 404 E_NOT_FOUND for an unknown snapshot', async () => {
    const response = await get('/api/pricing/aws-1999-01-01');
    expect(response.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe('E_NOT_FOUND');
  });
});

withDb('GET /api/preview-bundle', () => {
  it('is exactly a PreviewBundle with a combined digest and ETag', async () => {
    const response = await get('/api/preview-bundle');
    const body = previewBundleSchema.parse(response.json());
    expect(body.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(body.version).toBe(`pb-${body.digest.slice(0, 12)}`);
    expect(response.headers.etag).toBe(`"${body.digest}"`);
    expect(
      (await get('/api/preview-bundle', { 'if-none-match': response.headers.etag as string }))
        .statusCode,
    ).toBe(304);
  });

  it('carries the same digests /api/meta reports', async () => {
    const meta = (await get('/api/meta')).json();
    const bundle = (await get('/api/preview-bundle')).json();
    expect(bundle.bundles.catalog.digest).toBe(meta.digests.catalog);
    expect(bundle.bundles.pricing.digest).toBe(meta.digests.pricingSnapshot);
    expect(bundle.bundles.assumptions.digest).toBe(meta.digests.assumptions);
  });
});

describe('verifyBundles', () => {
  const tamper = (edit: (manifest: Record<string, unknown>) => void): string => {
    const manifest = JSON.parse(readFileSync(paths.bundlesManifest, 'utf8'));
    edit(manifest);
    const file = join(mkdtempSync(join(tmpdir(), 'bundles-')), 'manifest.json');
    writeFileSync(file, JSON.stringify(manifest));
    return file;
  };

  it('accepts the committed manifest', () => {
    const { manifest } = verifyBundles(paths.bundlesManifest);
    expect(manifest.digests['prompts']).toBe(loadPromptFiles().digest);
  });

  it('refuses prompt files its release was not built with', () => {
    const changed = { ...loadPromptFiles(), digest: '0'.repeat(64) };
    expect(() => verifyBundles(paths.bundlesManifest, undefined, undefined, changed)).toThrow(
      /"prompts"/,
    );
  });

  it('refuses a changed digest, version or missing file', () => {
    const digest = tamper((m) => ((m.digests as Record<string, string>).catalog = '0'.repeat(64)));
    expect(() => verifyBundles(digest)).toThrow(/catalog.*digest mismatch/);
    const version = tamper((m) => (m.pricingSnapshot = 'org-chart-1999-01-01'));
    expect(() => verifyBundles(version)).toThrow(BundleError);
    expect(() => verifyBundles('/nonexistent/manifest.json')).toThrow(/missing or malformed/);
  });
});
