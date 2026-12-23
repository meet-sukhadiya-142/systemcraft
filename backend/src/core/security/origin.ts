import { AppError } from '@systemcraft/domain';
import type { FastifyInstance } from 'fastify';
import { isApiRequest } from '../http/paths.js';

// IAM-NFR-04: an Origin check on every state-changing API request. Browsers send Origin on every
// POST, PUT, PATCH and DELETE, so a request from another site names that site and is refused. A request
// without Origin (curl, server-to-server) carries no browser cookie by accident and is allowed; the
// SameSite=Strict session cookie is the second layer.
const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const hostOf = (origin: string): string | null => {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
};

export function registerOriginCheck(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    if (!STATE_CHANGING.has(request.method) || !isApiRequest(request)) return;
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    const crossSite = fetchSite === 'cross-site';
    if (origin === undefined && !crossSite) return;
    if (!crossSite && origin !== undefined && hostOf(origin) === request.host.toLowerCase()) return;
    throw new AppError('E_BAD_REQUEST', 'Cross-site requests are refused.');
  });
}
