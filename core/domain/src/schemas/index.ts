import type { z } from 'zod';
import {
  errorEnvelopeSchema,
  healthzSchema,
  metaSchema,
  readyzSchema,
  sessionInfoSchema,
  sessionRequestSchema,
} from './platform.js';

export * from './platform.js';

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
  'session-request': sessionRequestSchema,
  'session-info': sessionInfoSchema,
};
