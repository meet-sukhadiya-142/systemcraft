import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// REPO §2: the dev server on 5173 proxies the API to the server on 3000 (server-sent events pass through); `@` is
// frontend/src; workers are ES modules. The server serves the production build (frontend/dist) with the security headers.
const api = 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': api, '/healthz': api, '/readyz': api, '/docs': api },
  },
  worker: { format: 'es' },
  build: { outDir: 'dist', sourcemap: true },
});
