import { readFile } from 'node:fs/promises';
import catalogFixture from '@systemcraft/domain/fixtures/api/catalog.json' with { type: 'json' };
import previewBundleFixture from '@systemcraft/domain/fixtures/api/preview-bundle.json' with { type: 'json' };
import {
  AppError,
  BundleManifest,
  CatalogResponse,
  PreviewBundle,
  type Bundles,
  type Card,
  type KnowledgeSubset,
  type PalettePrice,
  type ReferenceFormula,
} from '@systemcraft/domain';
import { ENGINE_VERSION } from '../compute/engine.js';
import { canonicalJson, sha256Hex } from '../hash.js';

// Module 01 §2.4 and A§7.7: the server starts only when every bundle it loads matches the committed manifest
// (backend/bundles.manifest.json, written by `pnpm bundles:manifest`). Loading itself belongs to the producers: module
// 02's loadBundles() (catalog, pricing, assumptions, palette prices through PricingProvider), module 10's knowledge
// bundle and module 11's prompts. A BundleSource adapts them, so tests can pass labelled fixture bundles.

/** Everything the producers' loaders return; the digests inside are recomputed from the content, never copied. */
export type LoadedBundles = {
  engineVersion: string;
  /** The catalog bundle carries the palette families (labels, groups, order) inside its digest. */
  bundles: Bundles;
  /** Variant IDs that pass the CONTRACTS §3.2 completeness check (derived, not part of any digest). */
  selectable: ReadonlySet<string>;
  palettePrices: PalettePrice[];
  formulas: ReferenceFormula[];
  knowledge: { version: string; subset: KnowledgeSubset; cards: Card[] };
  prompts: { version: string };
};

export type BundleSource = {
  load(): Promise<LoadedBundles>;
};

export type VerifiedBundles = LoadedBundles & {
  manifest: BundleManifest;
  previewBundle: PreviewBundle;
};

/** sha256Hex(canonicalJson(body)) for a bundle body without its `digest` member. */
function recomputedDigest(bundle: { digest: string }): string {
  return sha256Hex(canonicalJson({ ...bundle, digest: undefined }));
}

/**
 * Module 01's stand-in until module 02's loadBundles lands (module 01 §1.7 "stub bundles"): the committed contract
 * fixtures core/domain/fixtures/api/preview-bundle.json (catalog, pricing, assumptions, knowledge subset) and
 * catalog.json (palette prices). They are the labelled stub catalog: 13 P0 variants on the organisers' chart tiers, each
 * `fixture: true`. Every digest is recomputed here, so an edited fixture fails the manifest check like real data would.
 * No family card exists before module 10, so no variant is `selectable` yet (CONTRACTS §3.2). CAT-01 replaces this
 * function's body with loadBundles(); the manifest then records the real data.
 */
export function fixtureBundles(): LoadedBundles {
  const preview = PreviewBundle.parse(previewBundleFixture);
  const catalog = CatalogResponse.parse(catalogFixture);
  const parts = { ...preview.bundles, knowledge: preview.knowledge };
  const stale = Object.entries(parts)
    .filter(([, bundle]) => recomputedDigest(bundle) !== bundle.digest)
    .map(([name]) => ({ field: `/${name}/digest` }));
  if (stale.length > 0) {
    throw new AppError('E_BUNDLE_MISSING', 'A stub bundle fixture does not match its own digest', {
      details: stale,
    });
  }
  return {
    engineVersion: ENGINE_VERSION,
    bundles: preview.bundles,
    selectable: new Set(catalog.variants.filter((variant) => variant.selectable).map((v) => v.id)),
    palettePrices: catalog.palettePrices,
    formulas: [],
    knowledge: { version: 'kn-stub-empty', subset: preview.knowledge, cards: [] },
    prompts: { version: 'prompts-none' },
  };
}

/**
 * The repository's bundles, built into the server and its compute workers. The startup check (main.ts), every compute
 * worker and `pnpm bundles:manifest` load through this one source.
 */
export const repositoryBundleSource: BundleSource = {
  async load() {
    return fixtureBundles();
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
