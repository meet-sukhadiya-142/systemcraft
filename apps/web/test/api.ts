import type {
  CapacityResponse,
  CatalogResponse,
  CreateProjectResponse,
  ErrorEnvelope,
  GetProjectResponse,
  LatencyResponse,
  ListProjectsResponse,
  MetaResponse,
  SavedVersion,
  SessionResponse,
  VersionDetail,
} from '@systemcraft/domain';
import { vi } from 'vitest';
import capacityJson from '../../../fixtures/api/capacity.json' with { type: 'json' };
import catalogJson from '../../../fixtures/api/catalog.json' with { type: 'json' };
import createProjectJson from '../../../fixtures/api/create-project-response.blank.json' with { type: 'json' };
import staleParentJson from '../../../fixtures/api/error.stale-parent.json' with { type: 'json' };
import unauthenticatedJson from '../../../fixtures/api/error.unauthenticated.json' with { type: 'json' };
import getProjectJson from '../../../fixtures/api/get-project.i1.json' with { type: 'json' };
import latencyJson from '../../../fixtures/api/latency.json' with { type: 'json' };
import listProjectsJson from '../../../fixtures/api/list-projects.json' with { type: 'json' };
import metaJson from '../../../fixtures/api/meta.json' with { type: 'json' };
import savedVerifiedJson from '../../../fixtures/api/saved-version.verified.json' with { type: 'json' };
import sessionJson from '../../../fixtures/api/session-response.json' with { type: 'json' };
import versionDetailJson from '../../../fixtures/api/version-detail.i1.json' with { type: 'json' };

// Component-test API mocks fed by the server-generated samples in fixtures/api (one per response shape).

export const fixtures = {
  meta: metaJson as MetaResponse,
  session: sessionJson as SessionResponse,
  catalog: catalogJson as unknown as CatalogResponse,
  capacity: capacityJson as CapacityResponse,
  latency: latencyJson as LatencyResponse,
  listProjects: listProjectsJson as ListProjectsResponse,
  createProject: createProjectJson as CreateProjectResponse,
  getProject: getProjectJson as GetProjectResponse,
  versionDetail: versionDetailJson as unknown as VersionDetail,
  savedVerified: savedVerifiedJson as SavedVersion,
  errors: {
    staleParent: staleParentJson as ErrorEnvelope,
    unauthenticated: unauthenticatedJson as ErrorEnvelope,
  },
};

export type MockReply = { status?: number; body?: unknown; headers?: Record<string, string> };
export type MockRequest = { method: string; path: string; url: URL; body: unknown };
export type MockHandler = (request: MockRequest) => MockReply | Promise<MockReply>;
export type MockRoutes = Record<string, MockReply | MockHandler>;

/** An envelope reply (CONTRACTS §4). */
export function apiError(
  status: number,
  code: ErrorEnvelope['code'],
  message: string,
  extra: Partial<ErrorEnvelope> = {},
  headers: Record<string, string> = {},
): MockReply {
  return {
    status,
    body: { code, message, details: [], nodeId: null, edgeId: null, ...extra },
    headers: { 'x-request-id': 'req_testtesttesttest', ...headers },
  };
}

/**
 * Installs a fetch mock. Keys are `METHOD /path` with `:param` segments (the query string is ignored); a value is a
 * reply or a handler. Unknown routes answer 404 E_NOT_FOUND, so a missing mock fails loudly.
 */
export function mockFetch(routes: MockRoutes) {
  const calls: MockRequest[] = [];
  const compiled = Object.entries(routes).map(([key, reply]) => {
    const [method = 'GET', pattern = '/'] = key.split(' ');
    const regex = new RegExp(`^${pattern.replace(/:[a-zA-Z]+/g, '[^/]+')}$`);
    return { method, regex, reply };
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const request: MockRequest = { method, path: url.pathname, url, body };
    calls.push(request);
    const route = compiled.find(
      (entry) => entry.method === method && entry.regex.test(url.pathname),
    );
    const reply: MockReply = route
      ? typeof route.reply === 'function'
        ? await route.reply(request)
        : route.reply
      : apiError(404, 'E_NOT_FOUND', `No mock for ${method} ${url.pathname}`);
    const status = reply.status ?? 200;
    return new Response(
      reply.body === undefined || status === 204 || status === 304
        ? null
        : JSON.stringify(reply.body),
      { status, headers: { 'content-type': 'application/json', ...reply.headers } },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

/** The routes every signed-in page needs, from the samples. */
export function signedInRoutes(): MockRoutes {
  return {
    'GET /api/meta': { body: fixtures.meta },
    'GET /api/session': { body: fixtures.session },
    'GET /api/catalog': { body: fixtures.catalog, headers: { etag: '"catalog-etag"' } },
    'GET /api/catalog/capacity': { body: fixtures.capacity },
    'GET /api/catalog/latency': { body: fixtures.latency },
    'GET /api/projects': { body: fixtures.listProjects },
  };
}
