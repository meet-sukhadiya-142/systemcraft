import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// REPO §2: the dev server runs on 5173 and proxies /api to the server on 3000 (SSE passes through). The build goes to
// apps/web/dist, which the server serves (apps/server/src/config/paths.ts) and the image copies.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:3000' },
  },
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true },
});
