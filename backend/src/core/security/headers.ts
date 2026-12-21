import type { FastifyInstance } from 'fastify';
import { pathOf } from '../http/paths.js';

// Module 01 §2.3 [GD-18]: security headers on every response except Swagger UI, which keeps the plugin's own CSP.

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export const API_DOCS_PREFIX = '/docs';

export function isApiDocsPath(url: string): boolean {
  const path = pathOf(url);
  return path === API_DOCS_PREFIX || path.startsWith(`${API_DOCS_PREFIX}/`);
}

export function registerSecurityHeaders(app: FastifyInstance, options: { hsts: boolean }): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (isApiDocsPath(request.url)) {
      return payload;
    }
    reply.header('content-security-policy', CONTENT_SECURITY_POLICY);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    if (options.hsts) {
      reply.header('strict-transport-security', 'max-age=31536000');
    }
    return payload;
  });
}
