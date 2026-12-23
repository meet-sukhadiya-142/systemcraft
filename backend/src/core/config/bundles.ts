import { readFileSync } from 'node:fs';
import { defaultRawBundles, loadBundles, type LoadResult } from '@systemcraft/catalog';
import {
  type BundleManifest,
  bundleManifestSchema,
  hashCanonical,
  type PreviewBundle,
} from '@systemcraft/domain';
import { VERSION as ENGINE_VERSION } from '@systemcraft/engine';

// ARCHITECTURE §7.7: load the catalog, pricing and assumptions bundles through module 02's loadBundles(),
// then check their versions and SHA-256 digests against backend/bundles.manifest.json (written by
// `pnpm bundles:manifest`). Any difference stops the server: a silently changed price never ships.

export class BundleError extends Error {
  readonly code = 'E_BUNDLE_MISSING';
}

export type LoadedCatalog = Extract<LoadResult, { ok: true }>;

export interface VerifiedBundles {
  manifest: BundleManifest;
  /** True while a bundle family (knowledge, prompts) is still a stub. */
  stub: boolean;
  catalog: LoadedCatalog;
  /** The combined digest of the browser worker's preview bundle (CONTRACTS §5.3, §7). */
  previewDigest: string;
}

export function loadCatalog(): LoadedCatalog {
  const loaded = loadBundles(defaultRawBundles());
  if (!loaded.ok) {
    throw new BundleError(`catalog data is invalid: ${loaded.issues.slice(0, 5).join('; ')}`);
  }
  return loaded;
}

/** The manifest the committed data should have; `pnpm bundles:manifest` writes exactly this. */
export function expectedManifest(loaded: LoadedCatalog): BundleManifest {
  const { catalog, pricing, assumptions } = loaded.bundles;
  return {
    engine: ENGINE_VERSION,
    catalog: catalog.version,
    pricingSnapshot: pricing.snapshotId,
    assumptions: assumptions.version,
    knowledge: 'stub',
    prompts: 'stub',
    digests: {
      assumptions: assumptions.digest,
      catalog: catalog.digest,
      pricingSnapshot: pricing.digest,
    },
  };
}

export function verifyBundles(
  manifestPath: string,
  loaded: LoadedCatalog = loadCatalog(),
): VerifiedBundles {
  let manifest: BundleManifest;
  try {
    manifest = bundleManifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  } catch {
    throw new BundleError('bundles.manifest.json is missing or malformed');
  }
  const expected = expectedManifest(loaded);
  for (const key of ['engine', 'catalog', 'pricingSnapshot', 'assumptions'] as const) {
    if (manifest[key] !== expected[key]) {
      throw new BundleError(
        `bundle "${key}" version is ${manifest[key]}, data is ${expected[key]}; run pnpm bundles:manifest`,
      );
    }
  }
  const names = new Set([...Object.keys(manifest.digests), ...Object.keys(expected.digests)]);
  for (const name of names) {
    if (manifest.digests[name] !== expected.digests[name]) {
      throw new BundleError(`bundle "${name}" digest mismatch; run pnpm bundles:manifest`);
    }
  }
  return {
    manifest,
    stub: manifest.knowledge === 'stub' || manifest.prompts === 'stub',
    catalog: loaded,
    previewDigest: hashCanonical(expected.digests),
  };
}

/**
 * The browser worker's preview bundle (CONTRACTS §7): `GET /api/preview-bundle` serves exactly this body,
 * and `pnpm bundles:manifest` writes it as the check-12 fixture. The knowledge subset stays empty until
 * module 10's bundle exists.
 */
export const previewBundleBody = (verified: VerifiedBundles): PreviewBundle => ({
  version: `pb-${verified.previewDigest.slice(0, 12)}`,
  digest: verified.previewDigest,
  bundles: verified.catalog.bundles,
  knowledge: {},
});
