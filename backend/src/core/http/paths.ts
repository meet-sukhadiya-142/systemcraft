import type { FastifyRequest } from 'fastify';

/**
 * Whether a request targets the API. The router decodes the path before matching, so the raw URL is
 * not enough (`/%61pi/catalog` matches `/api/catalog`): use the matched route pattern, and for an
 * unmatched request the decoded path. A path that cannot be decoded counts as an API path (fail closed).
 */
export function isApiRequest(request: FastifyRequest): boolean {
  const route = request.routeOptions.url;
  if (route !== undefined && route !== '/*') return route.startsWith('/api/');
  const path = request.url.split('?', 1)[0] ?? '';
  try {
    return decodeURIComponent(path).startsWith('/api/');
  } catch {
    return true;
  }
}
