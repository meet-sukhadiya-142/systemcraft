import { defineConfig } from 'tsup';

// Entries grow with the server (main, worker, migrate, ledger-opening); see REPO §2.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  noExternal: [/^@systemcraft\//],
});
