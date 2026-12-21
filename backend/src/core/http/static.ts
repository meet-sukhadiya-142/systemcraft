import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import type { NotFoundFallback } from './errors.js';

// Module 01 §2.3: the server serves the SPA build. Any non-/api GET that matches no file falls back to index.html, so
// client-side routes survive a reload. Hashed assets are immutable; the shell is revalidated on every load.

const INDEX_HTML = 'index.html';
const IMMUTABLE = 'public, max-age=31536000, immutable';

export function hasWebBuild(dir: string): boolean {
  return existsSync(join(dir, INDEX_HTML));
}

export async function registerStatic(app: FastifyInstance, root: string): Promise<void> {
  await app.register(fastifyStatic, {
    root,
    // One route per built file; everything else reaches the not-found handler and its SPA fallback.
    wildcard: false,
    cacheControl: false,
    setHeaders(reply, path) {
      reply.header('cache-control', path.includes(`${sep}assets${sep}`) ? IMMUTABLE : 'no-cache');
    },
  });
}

export const spaFallback: NotFoundFallback = (reply) => reply.sendFile(INDEX_HTML);
