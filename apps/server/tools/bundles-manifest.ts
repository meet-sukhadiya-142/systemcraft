import { existsSync } from 'node:fs';
import { formatManifest, manifestFor, repositoryBundleSource } from '../src/config/bundles.js';
import { PATHS } from '../src/config/paths.js';
import { CHECK, complain, display, emit, run, say } from './shared.js';

// `pnpm bundles:manifest` writes apps/server/bundles.manifest.json (BundleManifest, A§7.7) from the digests the
// producers' loaders recompute; the server and every worker refuse to start on any difference. `--check` (CI and the
// image build) fails when the committed manifest is stale. Until a loader is wired there is nothing to generate: the
// write fails and the check reports the gate as pending, unless a manifest was committed without a loader.

run('bundles:manifest', async () => {
  const { pending } = repositoryBundleSource;
  if (pending !== undefined) {
    if (!CHECK) {
      throw new Error(`no bundle loader is wired yet; it arrives with ${pending}`);
    }
    if (existsSync(PATHS.manifest)) {
      complain(`${display(PATHS.manifest)} is committed, but no bundle loader can verify it yet`);
      return false;
    }
    say(`bundles:manifest --check: pending ${pending}; no manifest to check yet`);
    return true;
  }
  return emit(PATHS.manifest, formatManifest(manifestFor(await repositoryBundleSource.load())));
});
