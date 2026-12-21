import type {
  CapacityResponse,
  CatalogResponse,
  ConfirmedRequirement,
  CreateProjectRequest,
  CreateProjectResponse,
  GetProjectResponse,
  LatencyResponse,
  ListProjectsResponse,
  MetaResponse,
  PutRequirementRequest,
  PutRequirementResponse,
  SaveVersionRequest,
  SavedVersion,
  SetHeadRequest,
  SetHeadResponse,
  VersionDetail,
} from '@systemcraft/domain';
import { apiFetch, apiRequest } from './client';

// The CONTRACTS §5 routes the web app calls, one typed function each (session routes: session.ts). Hooks live in
// queries.ts; the project store calls these directly.

const enc = encodeURIComponent;

export function getMeta(): Promise<MetaResponse> {
  return apiFetch<MetaResponse>('/api/meta');
}

// GET /api/catalog carries ETag = sha256Hex(canonicalJson(body)) (CONTRACTS §2 Caching); clients send If-None-Match.
let catalogCache: { etag: string; body: CatalogResponse } | null = null;

export async function getCatalog(): Promise<CatalogResponse> {
  const headers: Record<string, string> = {};
  if (catalogCache !== null) {
    headers['if-none-match'] = catalogCache.etag;
  }
  const response = await apiRequest<CatalogResponse>('/api/catalog', { headers });
  if (response.status === 304 && catalogCache !== null) {
    return catalogCache.body;
  }
  const etag = response.headers.get('etag');
  catalogCache = etag === null ? null : { etag, body: response.data };
  return response.data;
}

export function getCapacity(): Promise<CapacityResponse> {
  return apiFetch<CapacityResponse>('/api/catalog/capacity');
}

export function getLatency(): Promise<LatencyResponse> {
  return apiFetch<LatencyResponse>('/api/catalog/latency');
}

export function listProjects(cursor: string | null, limit = 50): Promise<ListProjectsResponse> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) {
    query.set('cursor', cursor);
  }
  return apiFetch<ListProjectsResponse>(`/api/projects?${query.toString()}`);
}

export function createProject(request: CreateProjectRequest): Promise<CreateProjectResponse> {
  return apiFetch<CreateProjectResponse>('/api/projects', { method: 'POST', body: request });
}

export function getProject(projectId: string): Promise<GetProjectResponse> {
  return apiFetch<GetProjectResponse>(`/api/projects/${enc(projectId)}`);
}

export function saveVersion(projectId: string, request: SaveVersionRequest): Promise<SavedVersion> {
  return apiFetch<SavedVersion>(`/api/projects/${enc(projectId)}/versions`, {
    method: 'POST',
    body: request,
  });
}

export function getVersion(versionId: string): Promise<VersionDetail> {
  return apiFetch<VersionDetail>(`/api/versions/${enc(versionId)}`);
}

export function setHead(projectId: string, request: SetHeadRequest): Promise<SetHeadResponse> {
  return apiFetch<SetHeadResponse>(`/api/projects/${enc(projectId)}/head`, {
    method: 'PUT',
    body: request,
  });
}

export function getRequirement(projectId: string, rev: number): Promise<ConfirmedRequirement> {
  return apiFetch<ConfirmedRequirement>(
    `/api/projects/${enc(projectId)}/requirements/${String(rev)}`,
  );
}

export function putRequirement(
  projectId: string,
  request: PutRequirementRequest,
): Promise<PutRequirementResponse> {
  return apiFetch<PutRequirementResponse>(`/api/projects/${enc(projectId)}/requirement`, {
    method: 'PUT',
    body: request,
  });
}
