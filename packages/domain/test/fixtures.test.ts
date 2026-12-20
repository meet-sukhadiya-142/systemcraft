import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ArchitectureDoc, ScenarioComputation, ScenarioSet, ValidResult } from '../src/index.js';

// CONTRACTS §10 check 1: every file in packages/domain/fixtures/** parses with its Zod schema. The schema is chosen by
// the first dot-separated part of the file name (`<kind>.<case>.json`); a new kind must be registered here.
const FIXTURE_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  doc: ArchitectureDoc,
  'engine-result': ValidResult,
  'scenario-computation': ScenarioComputation,
  'scenario-set': ScenarioSet,
};

const fixturesDir = new URL('../fixtures/', import.meta.url);
const fixtureFiles = readdirSync(fixturesDir, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replaceAll('\\', '/'))
  .sort();

function readFixture(file: string): unknown {
  return JSON.parse(readFileSync(new URL(file, fixturesDir), 'utf8'));
}

function kindOf(file: string): string {
  return file.split('/').at(-1)?.split('.')[0] ?? '';
}

describe('domain fixtures', () => {
  it('include the I1 document', () => {
    expect(fixtureFiles).toContain('doc.i1.json');
  });

  it.each(fixtureFiles)('%s parses with its registered schema', (file) => {
    const schema = FIXTURE_SCHEMAS[kindOf(file)];
    if (schema === undefined) {
      throw new Error(
        `No schema registered for fixture kind '${kindOf(file)}' (${file}); add it to FIXTURE_SCHEMAS`,
      );
    }
    const parsed = schema.safeParse(readFixture(file));
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it.each(fixtureFiles.filter((file) => kindOf(file) === 'engine-result'))(
    '%s: a priced total equals the sum of its lines in micro-USD',
    (file) => {
      const result = ValidResult.parse(readFixture(file));
      if (result.cost.status === 'AVAILABLE') {
        const sum = result.cost.lines.reduce((total, line) => total + line.microUsd, 0);
        expect(result.cost.totalMicroUsd).toBe(sum);
      }
    },
  );

  it.skipIf(!fixtureFiles.includes('engine-result.i1.json'))(
    'engine-result.i1.json is priced with all eight I1 lines (E3 fixture, due D1 13:00)',
    () => {
      const result = ValidResult.parse(readFixture('engine-result.i1.json'));
      expect(result.cost.status).toBe('AVAILABLE');
      if (result.cost.status === 'AVAILABLE') {
        expect(result.cost.lines).toHaveLength(8);
      }
    },
  );
});
