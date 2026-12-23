import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// REPO §2: dev server on 5173; the API and the health checks go to the server on 3000.
// Keep the browser's Host (Vite's string shorthand would rewrite it to :3000): the server's Origin check
// (IAM-NFR-04) compares Origin with Host, as it does behind Caddy, which also keeps Host.
const server = { target: 'http://localhost:3000', changeOrigin: false };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': server, '/healthz': server, '/readyz': server },
  },
  worker: { format: 'es' },
});
