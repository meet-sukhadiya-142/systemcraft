import { cpSync } from 'node:fs';
import { defineConfig } from 'tsup';

// REPO §2: the server bundle (main), the compute worker and the migrate command; module 08 adds
// modules/jobs/ledger-opening. Workspace packages are bundled; npm dependencies stay external. The committed migrations
// are copied to dist/migrations. The image passes BUILD_SHA and BUILD_TIME, which /api/meta reports.
export default defineConfig({
  entry: {
    main: 'src/main.ts',
    'core/compute/worker': 'src/core/compute/worker.ts',
    'core/migrate': 'src/core/migrate.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  noExternal: [/^@systemcraft\//],
  define: {
    __BUILD_SHA__: JSON.stringify(process.env['BUILD_SHA'] ?? ''),
    __BUILT_AT__: JSON.stringify(process.env['BUILD_TIME'] ?? ''),
  },
  onSuccess: async () => {
    cpSync('../database/migrations', 'dist/migrations', { recursive: true });
  },
});
