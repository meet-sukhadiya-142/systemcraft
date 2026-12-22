import { readFileSync } from 'node:fs';
import { type BundleManifest, bundleManifestSchema } from '@systemcraft/domain';

// ARCHITECTURE §7.7: read backend/bundles.manifest.json and verify every bundle digest at startup.
// Module 02's loadBundles() supplies the recomputed digests; until it lands (D8), the manifest is a stub
// with no digests and verification only checks its shape.

export class BundleError extends Error {
  readonly code = 'E_BUNDLE_MISSING';
}

export interface VerifiedBundles {
  manifest: BundleManifest;
  stub: boolean;
}

export function verifyBundles(
  manifestPath: string,
  computed: Record<string, string> = {},
): VerifiedBundles {
  let manifest: BundleManifest;
  try {
    manifest = bundleManifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  } catch {
    throw new BundleError('bundles.manifest.json is missing or malformed');
  }
  for (const [bundle, digest] of Object.entries(manifest.digests)) {
    if (computed[bundle] !== digest) throw new BundleError(`bundle "${bundle}" digest mismatch`);
  }
  return { manifest, stub: Object.keys(manifest.digests).length === 0 };
}
