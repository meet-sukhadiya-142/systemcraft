import type { z } from 'zod';
import {
  Card,
  CapacityResponse,
  CatalogResponse,
  CreateProjectRequest,
  CreateProjectResponse,
  DerivationResponse,
  ErrorEnvelope,
  GetProjectResponse,
  HealthResponse,
  LatencyResponse,
  ListProjectsResponse,
  ListVersionsResponse,
  MetaResponse,
  PreviewBundle,
  PricingResponse,
  ReadyResponse,
  ReferenceResponse,
  RenameProjectRequest,
  RenameProjectResponse,
  RunRequest,
  RunResponse,
  SavedVersion,
  SaveVersionRequest,
  SessionRequest,
  SessionResponse,
  SetHeadRequest,
  SetHeadResponse,
  StoredRun,
  VersionDetail,
  VersionDiff,
} from '@systemcraft/domain';

// CONTRACTS §10 check 1 for fixtures/api/**: E2's request and response mocks. A file named `<kind>[.<case>].json` is
// parsed with the schema registered for its kind; `pnpm fixtures:api` writes them and the contracts job parses them.

export const API_FIXTURE_SCHEMAS = {
  'session-request': SessionRequest,
  'session-response': SessionResponse,
  health: HealthResponse,
  ready: ReadyResponse,
  meta: MetaResponse,
  catalog: CatalogResponse,
  capacity: CapacityResponse,
  latency: LatencyResponse,
  pricing: PricingResponse,
  reference: ReferenceResponse,
  card: Card,
  'preview-bundle': PreviewBundle,
  'create-project-request': CreateProjectRequest,
  'create-project-response': CreateProjectResponse,
  'list-projects': ListProjectsResponse,
  'get-project': GetProjectResponse,
  'rename-project-request': RenameProjectRequest,
  'rename-project-response': RenameProjectResponse,
  'save-version-request': SaveVersionRequest,
  'saved-version': SavedVersion,
  'list-versions': ListVersionsResponse,
  'version-detail': VersionDetail,
  'version-diff': VersionDiff,
  'set-head-request': SetHeadRequest,
  'set-head-response': SetHeadResponse,
  'run-request': RunRequest,
  'run-response': RunResponse,
  'stored-run': StoredRun,
  derivation: DerivationResponse,
  error: ErrorEnvelope,
} as const satisfies Record<string, z.ZodType>;

export type ApiFixtureKind = keyof typeof API_FIXTURE_SCHEMAS;

const SCHEMA_BY_KIND: ReadonlyMap<string, z.ZodType> = new Map(Object.entries(API_FIXTURE_SCHEMAS));

export function apiFixtureKind(file: string): string {
  return file.replaceAll('\\', '/').split('/').at(-1)?.split('.')[0] ?? '';
}

export function apiFixtureSchema(file: string): z.ZodType | undefined {
  return SCHEMA_BY_KIND.get(apiFixtureKind(file));
}
