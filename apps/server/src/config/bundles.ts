import { readFile } from 'node:fs/promises';
import { loadBundles } from '@systemcraft/catalog';
import { catalogData } from '@systemcraft/catalog/data';
import {
  AppError,
  BundleManifest,
  PreviewBundle,
  type Bundles,
  type Card,
  type Issue,
  type KnowledgeSubset,
  type PalettePrice,
  type ReferenceFormula,
} from '@systemcraft/domain';
import { ENGINE_VERSION } from '@systemcraft/engine';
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
};

export type VerifiedBundles = LoadedBundles & {
  manifest: BundleManifest;
  previewBundle: PreviewBundle;
};

/**
 * Day 1 stand-ins for the bundles whose producers have not landed. Each is replaced here, in the change that wires its
 * producer (owner E4); the manifest records whatever this source loads.
 */
function day1StandIns(): Pick<LoadedBundles, 'formulas' | 'knowledge' | 'prompts'> {
  const empty = { traits: [], rules: [], capabilities: [], checklist: [] };
  return {
    // E1-D3-03 (the formula registry): /api/reference lists E1's formulas once it lands (DEV-4 E4-D1-05).
    formulas: [],
    // E4-D2-04 (knowledge v1, packages/knowledge). Without a family card no variant passes the CONTRACTS §3.2
    // completeness check, so nothing is selectable until then.
    knowledge: {
      version: 'kn-d1-empty',
      subset: { ...empty, digest: sha256Hex(canonicalJson(empty)) },
      cards: [],
    },
    // The server runs no prompt yet: E3's versioned prompt files (packages/ai/prompts, extract@v1 from E3-D1-04) enter
    // the image with the job runner that runs E3's pipelines (E4-D3-01), which sets this version from them.
    prompts: { version: 'prompts-d1-none' },
  };
}

/** What a family card contributes to loadBundles' completeness check: the variants it covers. */
function cardCoverage(cards: readonly Card[]): { cardId: string; variants: string[] }[] {
  return cards.flatMap((card) =>
    card.kind === 'component' ? [{ cardId: card.cardId, variants: card.variants }] : [],
  );
}

function issueText(issue: Issue): string {
  return issue.field === undefined ? issue.message : `${issue.message} (${issue.field})`;
}

/**
 * E1's loadBundles over catalog, pricing and assumptions data (it recomputes every digest, derives `selectable` and
 * prices the palette), with the engine version and the stand-ins above. Data that fails to load stops the caller with
 * E_BUNDLE_MISSING listing every issue, so nothing unverified is served.
 */
export function bundlesOf(data: typeof catalogData): LoadedBundles {
  const standIns = day1StandIns();
  const loaded = loadBundles({ ...data, cards: cardCoverage(standIns.knowledge.cards) });
  if (!loaded.ok) {
    throw new AppError(
      'E_BUNDLE_MISSING',
      `The bundles failed to load: ${loaded.issues.map(issueText).join('; ')}`,
      { details: loaded.issues },
    );
  }
  return {
    engineVersion: ENGINE_VERSION,
    bundles: loaded.bundles,
    selectable: new Set(loaded.selectable),
    palettePrices: loaded.palettePrices,
    ...standIns,
  };
}

/**
 * The repository's bundles: the committed data of `@systemcraft/catalog/data` (E1-D1-02, the labelled D1 stubs),
 * imported statically, so the built server and its compute worker carry it. The startup check (main.ts), every compute
 * worker and `pnpm bundles:manifest` load through this one source.
 */
export const repositoryBundleSource: BundleSource = {
  async load() {
    return bundlesOf(catalogData);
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
