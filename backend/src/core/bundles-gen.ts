import { writeFileSync } from 'node:fs';
import {
  expectedManifest,
  loadCatalog,
  loadKnowledgeBundle,
  previewBundleBody,
  verifyBundles,
} from './config/bundles.js';
import { paths } from './config/paths.js';

// `pnpm bundles:manifest`: writes backend/bundles.manifest.json from the committed catalog and knowledge data, then the
// preview-bundle fixture (CONTRACTS §10 check 12) from the verified bundles. CI regenerates both
// (`pnpm ci:generated`) and fails if either drifts from the data.
const loaded = loadCatalog();
const knowledge = loadKnowledgeBundle();
writeFileSync(
  paths.bundlesManifest,
  `${JSON.stringify(expectedManifest(loaded, knowledge), null, 2)}\n`,
);
process.stdout.write(`wrote ${paths.bundlesManifest}\n`);
// One line: the fixture is large and only ever read by machines (it is excluded from Prettier).
writeFileSync(
  paths.previewBundleFixture,
  `${JSON.stringify(previewBundleBody(verifyBundles(paths.bundlesManifest, loaded, knowledge)))}\n`,
);
process.stdout.write(`wrote ${paths.previewBundleFixture}\n`);
