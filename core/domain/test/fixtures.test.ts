import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiFixtureSchemas } from '../src/index.js';

// CONTRACTS §10 check 1: every API fixture parses with its schema, and each schema converts to JSON Schema.
const dir = new URL('../fixtures/api/', import.meta.url);
const files = readdirSync(dir).filter((name) => name.endsWith('.json'));

describe('API fixtures', () => {
  it('exist', () => expect(files.length).toBeGreaterThan(0));

  it.each(files)('%s parses with its schema', (file) => {
    const schema = apiFixtureSchemas[file.split('.')[0] ?? ''];
    expect(schema, `no schema registered for ${file}`).toBeDefined();
    const result = schema!.safeParse(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
    expect(result.error?.issues).toBeUndefined();
  });

  it.each(Object.keys(apiFixtureSchemas))('%s converts to JSON Schema', (name) => {
    expect(() => z.toJSONSchema(apiFixtureSchemas[name]!, { io: 'input' })).not.toThrow();
  });
});
