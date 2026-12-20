import { readFile } from 'node:fs/promises';
import {
  AppError,
  BundleManifest,
  PreviewBundle,
  type Bundles,
  type Card,
  type KnowledgeSubset,
  type PalettePrice,
  type ReferenceFormula,
} from '@systemcraft/domain';
import { canonicalJson, sha256Hex } from '../services/hash.js';

// DEV-4 §3.4 and A§7.7: the server starts only when every bundle it loads matches the committed manifest
// (apps/server/bundles.manifest.json, written by `pnpm bundles:manifest`). Loading itself belongs to the producers:
// E1's loadBundles() (catalog, pricing, assumptions, palette prices through PricingProvider), E4's knowledge bundle
// and E3's prompts. A BundleSource adapts them, so tests can pass labelled fixture bundles.

/** Everything the producers' loaders return; the digests inside are recomputed by them, never copied from files. */
export type LoadedBundles = {
  engineVersion: string;
  /** The catalog bundle carries the palette families (labels, groups, order) inside its digest. */
  bundles: Bundles;
  /** Variant IDs that pass the §3.2 completeness check (derived by loadBundles, not part of any digest). */
  selectable: ReadonlySet<string>;
  palettePrices: PalettePrice[];
  formulas: ReferenceFormula[];
  knowledge: { version: string; subset: KnowledgeSubset; cards: Card[] };
  prompts: { version: string };
};

export type BundleSource = {
  load(): Promise<LoadedBundles>;
  /** Set while a producer's loader is not wired yet, naming the task that delivers it. */
  pending?: string;
};

export type VerifiedBundles = LoadedBundles & {
  manifest: BundleManifest;
  previewBundle: PreviewBundle;
};

/**
 * The repository's bundles. The catalog, pricing and assumptions loaders are E1's (E1-D1-02), knowledge is E4's
 * (E4-D2) and the prompt versions are E3's; this source is wired to them when they land (owner E4). Until then the
 * server and `pnpm bundles:manifest` stop with E_BUNDLE_MISSING instead of serving unverified data.
 */
export const repositoryBundleSource: BundleSource = {
  pending: 'E1-D1-02 (loadBundles)',
  load() {
    return Promise.reject(
      new AppError(
        'E_BUNDLE_MISSING',
        'No bundle loader is wired yet: catalog, pricing and assumptions arrive with E1-D1-02 (loadBundles)',
      ),
    );
  },
};

export function manifestFor(loaded: LoadedBundles): BundleManifest {
  const { catalog, pricing, assumptions } = loaded.bundles;
  return {
    engine: loaded.engineVersion,
    catalog: catalog.version,
    pricingSnapshot: pricing.snapshotId,
    assumptions: assumptions.version,
    knowledge: loaded.knowledge.version,
    prompts: loaded.prompts.version,
    digests: {
      catalog: catalog.digest,
      pricing: pricing.digest,
      assumptions: assumptions.digest,
      knowledge: loaded.knowledge.subset.digest,
    },
  };
}

/** Stable text for the committed manifest file (sorted keys, two-space indent, final newline). */
export function formatManifest(manifest: BundleManifest): string {
  return `${JSON.stringify(JSON.parse(canonicalJson(manifest)), null, 2)}\n`;
}

export async function readManifest(path: string): Promise<BundleManifest> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new AppError(
      'E_BUNDLE_MISSING',
      'bundles.manifest.json is missing; run pnpm bundles:manifest',
      {
        cause: error,
      },
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new AppError('E_BUNDLE_MISSING', 'bundles.manifest.json is not valid JSON', {
      cause: error,
    });
  }
  const parsed = BundleManifest.safeParse(json);
  if (!parsed.success) {
    throw new AppError('E_BUNDLE_MISSING', 'bundles.manifest.json does not match BundleManifest', {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

/** Compares every version and digest with the manifest; any difference stops the server (exit 1). */
export function verifyBundles(loaded: LoadedBundles, manifest: BundleManifest): VerifiedBundles {
  const actual = manifestFor(loaded);
  const mismatches: { field: string }[] = [];
  for (const key of [
    'engine',
    'catalog',
    'pricingSnapshot',
    'assumptions',
    'knowledge',
    'prompts',
  ] as const) {
    if (actual[key] !== manifest[key]) {
      mismatches.push({ field: `/${key}` });
    }
  }
  const digestKeys = new Set([...Object.keys(actual.digests), ...Object.keys(manifest.digests)]);
  for (const key of [...digestKeys].sort()) {
    if (actual.digests[key] !== manifest.digests[key]) {
      mismatches.push({ field: `/digests/${key}` });
    }
  }
  if (mismatches.length > 0) {
    throw new AppError('E_BUNDLE_MISSING', 'Bundles do not match bundles.manifest.json', {
      details: mismatches,
    });
  }
  return { ...loaded, manifest, previewBundle: previewBundleOf(loaded) };
}

/** §7 PreviewBundle: versioned as one unit, its digest over the four bundle digests. */
export function previewBundleOf(loaded: LoadedBundles): PreviewBundle {
  const { digests } = manifestFor(loaded);
  const digest = sha256Hex(canonicalJson(digests));
  return PreviewBundle.parse({
    version: `pb-${digest.slice(0, 12)}`,
    digest,
    bundles: loaded.bundles,
    knowledge: loaded.knowledge.subset,
  });
}
