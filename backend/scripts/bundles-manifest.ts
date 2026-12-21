import { formatManifest, manifestFor, repositoryBundleSource } from '../src/core/config/bundles.js';
import { PATHS } from '../src/core/config/paths.js';
import { emit, run } from './shared.js';

// `pnpm bundles:manifest` writes backend/bundles.manifest.json (BundleManifest, A§7.7, PLT-07) from the versions and
// digests the server's own bundle source recomputes; the server and every compute worker refuse to start on any
// difference. `--check` (CI and the image build) fails when the committed manifest is missing or stale.

run('bundles:manifest', async () =>
  emit(PATHS.manifest, formatManifest(manifestFor(await repositoryBundleSource.load()))),
);
