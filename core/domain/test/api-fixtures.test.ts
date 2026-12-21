import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
} from '../src/index.js';

// CONTRACTS §10 check 1 for core/domain/fixtures/api/** (PLT-05): one request or response sample per shape, used by the
// web app's fixture mode. A file named `<kind>[.<case>].json` parses with the schema registered for its kind.
const API_FIXTURE_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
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
};

const apiDir = new URL('../fixtures/api/', import.meta.url);
const apiFiles = readdirSync(apiDir, { encoding: 'utf8' })
  .filter((file) => file.endsWith('.json'))
  .sort();

function kindOf(file: string): string {
  return file.split('.')[0] ?? '';
}

describe('API fixtures', () => {
  it('include the samples the web app mocks', () => {
    expect(apiFiles).toEqual(
      expect.arrayContaining([
        'catalog.json',
        'preview-bundle.json',
        'session-response.json',
        'meta.json',
        'list-projects.json',
        'list-projects.page1.json',
        'list-projects.page2.json',
        'saved-version.verified.json',
        'saved-version.pending.json',
        'saved-version.invalid.json',
        'run-response.i1.json',
        'stored-run.i1.json',
        'derivation.db-rho.json',
        'error.stale-parent.json',
        'error.access-denied.json',
        'error.foreign-project.json',
        'error.rate-limited.json',
        'error.graph-invalid.json',
      ]),
    );
  });

  it.each(apiFiles)('%s parses with its registered schema', (file) => {
    const schema = API_FIXTURE_SCHEMAS[kindOf(file)];
    if (schema === undefined) {
      throw new Error(`No schema registered for API fixture kind '${kindOf(file)}' (${file})`);
    }
    const parsed = schema.safeParse(JSON.parse(readFileSync(new URL(file, apiDir), 'utf8')));
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it('the meta sample names no gateway field (CONTRACTS §5.2)', () => {
    const text = readFileSync(new URL('meta.json', apiDir), 'utf8');
    for (const name of ['LLM_', 'baseUrl', 'apiKey', 'modelRoutes', 'caBundle']) {
      expect(text).not.toContain(name);
    }
  });
});
