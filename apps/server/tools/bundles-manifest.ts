import { formatManifest, manifestFor, repositoryBundleSource } from '../src/config/bundles.js';
import { PATHS } from '../src/config/paths.js';
import { emit, run } from './shared.js';

// `pnpm bundles:manifest` writes apps/server/bundles.manifest.json (BundleManifest, A§7.7) from the versions and the
// digests that the server's own bundle source recomputes (E1's loadBundles over the committed data, the engine version
// and the Day 1 stand-ins); the server and every worker refuse to start on any difference. `--check` (CI and the image
// build) fails when the committed manifest is missing or stale.

run('bundles:manifest', async () =>
  emit(PATHS.manifest, formatManifest(manifestFor(await repositoryBundleSource.load()))),
);
