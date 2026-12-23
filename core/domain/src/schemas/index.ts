import type { z } from 'zod';
import { errorEnvelopeSchema, healthzSchema, metaSchema, readyzSchema } from './platform.js';
import {
  judgeSessionRequestSchema,
  loginRequestSchema,
  meSchema,
  signupRequestSchema,
} from './identity.js';
import { architectureDocSchema, engineInputSchema } from './graph.js';
import { savedVersionSchema, storedRunSchema } from './engine.js';
import {
  createProjectRequestSchema,
  createProjectResponseSchema,
  engineRunRequestSchema,
  engineRunResponseSchema,
  listProjectsResponseSchema,
  saveVersionRequestSchema,
} from './routes.js';

export * from './platform.js';
export * from './graph.js';
export * from './catalog.js';
export * from './engine.js';
export * from './routes.js';
export * from './identity.js';

/**
 * Schema for each fixture in `core/domain/fixtures/api/`, keyed by the file name up to its first dot
 * (`meta.preview.json` → `meta`). CONTRACTS §10 check 1 parses every fixture with its schema; a fixture
 * without an entry here fails the check. Each module adds its keys with its contract PR.
 */
export const apiFixtureSchemas: Record<string, z.ZodType> = {
  'error-envelope': errorEnvelopeSchema,
  healthz: healthzSchema,
  readyz: readyzSchema,
  meta: metaSchema,
  'signup-request': signupRequestSchema,
  'login-request': loginRequestSchema,
  'judge-session-request': judgeSessionRequestSchema,
  me: meSchema,
  'architecture-doc': architectureDocSchema,
  'engine-input': engineInputSchema,
  'saved-version': savedVersionSchema,
  'stored-run': storedRunSchema,
  'project-create-request': createProjectRequestSchema,
  'project-create-response': createProjectResponseSchema,
  'project-list': listProjectsResponseSchema,
  'version-save-request': saveVersionRequestSchema,
  'engine-run-request': engineRunRequestSchema,
  'engine-run-response': engineRunResponseSchema,
};
