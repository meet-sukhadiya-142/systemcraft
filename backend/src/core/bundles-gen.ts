import { writeFileSync } from 'node:fs';
import { expectedManifest, loadCatalog } from './config/bundles.js';
import { paths } from './config/paths.js';

// `pnpm bundles:manifest`: writes backend/bundles.manifest.json from the committed catalog data. CI regenerates
// it (`pnpm ci:generated`) and fails if the committed manifest drifts from the data.
writeFileSync(
  paths.bundlesManifest,
  `${JSON.stringify(expectedManifest(loadCatalog()), null, 2)}\n`,
);
process.stdout.write(`wrote ${paths.bundlesManifest}\n`);
