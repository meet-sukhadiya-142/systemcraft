import { defineConfig } from 'tsup';

// One entry per command the image runs (REPO §2): the server, migrate, the compute worker and the llm check.
export default defineConfig({
  entry: {
    main: 'src/main.ts',
    'core/migrate': 'src/core/migrate.ts',
    'core/compute/worker': 'src/core/compute/worker.ts',
    'core/llm': 'src/core/llm.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  noExternal: [/^@systemcraft\//],
});
