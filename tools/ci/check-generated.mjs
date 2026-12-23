// `pnpm ci:generated` (REPO §8 stage 9): regenerates the committed artefacts and fails if any changed.
// Compares file contents before and after, so it also works before the files are committed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tracked = [
  'docs/openapi.json',
  'database/migrations',
  'core/catalog/data/pricing',
  'backend/bundles.manifest.json',
  'core/domain/fixtures/api/preview-bundle.json',
];
const generators = [
  ['pricing:build', 'the pricing snapshot from the organiser chart and AWS reference record'],
  [
    'bundles:manifest',
    'backend/bundles.manifest.json and the preview-bundle fixture from the catalog data',
  ],
  ['openapi:gen', 'docs/openapi.json from the server routes'],
  ['db:generate', 'database/migrations from the Drizzle schema'],
];

function files(path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full).flatMap((name) => files(relative(root, join(full, name))));
}

function snapshot() {
  return new Map(
    tracked.flatMap(files).map((file) => [
      file,
      createHash('sha256')
        .update(readFileSync(join(root, file)))
        .digest('hex'),
    ]),
  );
}

const before = snapshot();
for (const [script, what] of generators) {
  const run = spawnSync('pnpm', ['run', '--silent', script], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    shell: process.platform === 'win32',
  });
  if (run.status !== 0) {
    console.error(`✖ pnpm ${script} failed (${what}).`);
    process.exit(1);
  }
}
const after = snapshot();

const changed = [...new Set([...before.keys(), ...after.keys()])]
  .filter((file) => before.get(file) !== after.get(file))
  .sort();
if (changed.length > 0) {
  console.error('✖ Generated files are stale. Commit the regenerated files:');
  for (const file of changed)
    console.error(
      `  ${before.has(file) ? (after.has(file) ? 'changed' : 'removed') : 'added'}  ${file}`,
    );
  process.exit(1);
}
console.log(`✔ Generated files are fresh (${after.size} checked).`);
