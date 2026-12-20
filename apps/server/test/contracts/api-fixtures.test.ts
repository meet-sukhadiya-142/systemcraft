import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PATHS } from '../../src/config/paths.js';
import { apiFixtureKind, apiFixtureSchema } from '../support/api-fixtures.js';

// CONTRACTS §10 check 1 for fixtures/api/** (E2's mocks): every file parses with the schema registered for its kind.

const fixturesDir = join(PATHS.serverRoot, '..', '..', 'fixtures', 'api');
const fixtureFiles = readdirSync(fixturesDir, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replaceAll('\\', '/'))
  .sort();

describe('API fixtures', () => {
  it('include the samples E2 mocks on Day 1', () => {
    expect(fixtureFiles).toEqual(
      expect.arrayContaining([
        'catalog.json',
        'preview-bundle.json',
        'session-response.json',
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
        'error.whatif-refused.json',
      ]),
    );
  });

  it.each(fixtureFiles)('%s parses with its registered schema', (file) => {
    const schema = apiFixtureSchema(file);
    if (schema === undefined) {
      throw new Error(
        `No schema registered for fixture kind '${apiFixtureKind(file)}' (${file}); add it to API_FIXTURE_SCHEMAS`,
      );
    }
    const parsed = schema.safeParse(JSON.parse(readFileSync(join(fixturesDir, file), 'utf8')));
    expect(parsed.error?.issues ?? []).toEqual([]);
  });
});
