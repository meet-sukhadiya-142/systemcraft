import { readFileSync } from 'node:fs';
import { loadPrompts, type PromptLibrary } from '@systemcraft/ai';
import { defaultRawBundles, loadBundles, type LoadResult } from '@systemcraft/catalog';
import {
  type BundleManifest,
  bundleManifestSchema,
  hashCanonical,
  type PreviewBundle,
} from '@systemcraft/domain';
import { VERSION as ENGINE_VERSION } from '@systemcraft/engine';
import { type KnowledgeLoad, knowledgeSubset, loadDefaultKnowledge } from '@systemcraft/knowledge';
import { paths } from './paths.js';

// ARCHITECTURE §7.7: load the catalog, pricing and assumptions bundles through module 02's loadBundles() and the
// knowledge bundle through module 10's loader, then check their versions and SHA-256 digests against
// backend/bundles.manifest.json (written by `pnpm bundles:manifest`). Any difference stops the server: a silently
// changed price, fact or prompt never ships.

export class BundleError extends Error {
  readonly code = 'E_BUNDLE_MISSING';
}

export type LoadedCatalog = Extract<LoadResult, { ok: true }>;
export type LoadedKnowledge = Extract<KnowledgeLoad, { ok: true }>;

export interface VerifiedBundles {
  manifest: BundleManifest;
  catalog: LoadedCatalog;
  /** The approved knowledge bundle (module 10) and the cards excluded until reviewed. */
  knowledge: LoadedKnowledge;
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

export function loadKnowledgeBundle(): LoadedKnowledge {
  const loaded = loadDefaultKnowledge();
  if (!loaded.ok) {
    throw new BundleError(`knowledge data is invalid: ${loaded.issues.slice(0, 5).join('; ')}`);
  }
  return loaded;
}

/** The versioned prompt files (module 11). verifyBundles() checks them against the manifest. */
export function loadPromptFiles(): PromptLibrary {
  try {
    return loadPrompts(paths.prompts);
  } catch (error) {
    throw new BundleError(`prompt files: ${error instanceof Error ? error.message : 'unreadable'}`);
  }
}

/** The manifest the committed data should have; `pnpm bundles:manifest` writes exactly this. */
export function expectedManifest(
  loaded: LoadedCatalog,
  knowledge: LoadedKnowledge = loadKnowledgeBundle(),
  prompts: PromptLibrary = loadPromptFiles(),
): BundleManifest {
  const { catalog, pricing, assumptions } = loaded.bundles;
  return {
    engine: ENGINE_VERSION,
    catalog: catalog.version,
    pricingSnapshot: pricing.snapshotId,
    assumptions: assumptions.version,
    knowledge: knowledge.knowledge.version,
    prompts: `pr-${prompts.digest.slice(0, 12)}`,
    digests: {
      assumptions: assumptions.digest,
      catalog: catalog.digest,
      knowledge: knowledge.knowledge.digest,
      pricingSnapshot: pricing.digest,
      prompts: prompts.digest,
    },
  };
}

export function verifyBundles(
  manifestPath: string,
  loaded: LoadedCatalog = loadCatalog(),
  knowledge: LoadedKnowledge = loadKnowledgeBundle(),
  prompts: PromptLibrary = loadPromptFiles(),
): VerifiedBundles {
  let manifest: BundleManifest;
  try {
    manifest = bundleManifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  } catch {
    throw new BundleError('bundles.manifest.json is missing or malformed');
  }
  const expected = expectedManifest(loaded, knowledge, prompts);
  for (const key of [
    'engine',
    'catalog',
    'pricingSnapshot',
    'assumptions',
    'knowledge',
    'prompts',
  ] as const) {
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
  // The browser never gets the prompts, so changing one leaves its bundle as it was.
  const browser = Object.fromEntries(
    Object.entries(expected.digests).filter(([name]) => name !== 'prompts'),
  );
  return {
    manifest,
    catalog: loaded,
    knowledge,
    previewDigest: hashCanonical(browser),
  };
}

/**
 * The browser worker's preview bundle (CONTRACTS §7): `GET /api/preview-bundle` serves exactly this body,
 * and `pnpm bundles:manifest` writes it as the check-12 fixture. The knowledge part is the subset G4, G5 and
 * policyFor read (module 10).
 */
export const previewBundleBody = (verified: VerifiedBundles): PreviewBundle => ({
  version: `pb-${verified.previewDigest.slice(0, 12)}`,
  digest: verified.previewDigest,
  bundles: verified.catalog.bundles,
  knowledge: knowledgeSubset(verified.knowledge.knowledge),
});
