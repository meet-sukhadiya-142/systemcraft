import { cpSync } from 'node:fs';
import { defineConfig } from 'tsup';

// REPO §2: the server bundle (main), the compute worker and the migration CLI. Workspace packages are bundled; npm
// dependencies stay external. The image passes BUILD_SHA and BUILD_TIME, which /api/meta reports.
export default defineConfig({
  entry: {
    main: 'src/main.ts',
    'compute/worker': 'src/compute/worker.ts',
    'db/migrate': 'src/db/migrate.ts',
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
    cpSync('src/db/migrations', 'dist/db/migrations', { recursive: true });
  },
});
