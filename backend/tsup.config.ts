import { cpSync } from 'node:fs';
import { defineConfig } from 'tsup';

// One entry per command the image runs (REPO §2): the server, migrate, the compute worker, the llm check and
// the T1 ledger opening entry (module 08).
export default defineConfig({
  entry: {
    main: 'src/main.ts',
    'core/migrate': 'src/core/migrate.ts',
    'core/compute/worker': 'src/core/compute/worker.ts',
    'core/llm': 'src/core/llm.ts',
    'modules/jobs/ledger-opening': 'src/modules/jobs/ledger-opening.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  noExternal: [/^@systemcraft\//],
  // The prompt files are read at start-up and checked against bundles.manifest.json.
  onSuccess: async () => cpSync('../ai/pipelines/prompts', 'dist/prompts', { recursive: true }),
});
