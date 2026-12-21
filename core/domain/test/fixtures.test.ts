import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ArchitectureDoc,
  LlmFixture,
  LlmFixtureIndex,
  ScenarioComputation,
  ScenarioSet,
  ValidResult,
} from '../src/index.js';

// CONTRACTS §10 check 1: every file in core/domain/fixtures/*.json parses with its Zod schema. The schema is chosen by
// the first dot-separated part of the file name (`<kind>.<case>.json`); a new kind must be registered here. The API
// request and response samples in fixtures/api/ have their own registry (api-fixtures.test.ts).
const FIXTURE_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  doc: ArchitectureDoc,
  'engine-result': ValidResult,
  'scenario-computation': ScenarioComputation,
  'scenario-set': ScenarioSet,
};

const fixturesDir = new URL('../fixtures/', import.meta.url);
const fixtureFiles = readdirSync(fixturesDir, { encoding: 'utf8' })
  .filter((file) => file.endsWith('.json'))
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
    'engine-result.i1.json is priced with all eight I1 lines totalling 3,341,340,879 micro-USD (ENG-02 fixture)',
    () => {
      const result = ValidResult.parse(readFixture('engine-result.i1.json'));
      expect(result.cost.status).toBe('AVAILABLE');
      if (result.cost.status === 'AVAILABLE') {
        expect(result.cost.lines).toHaveLength(8);
        expect(result.cost.totalMicroUsd).toBe(3_341_340_879);
      }
    },
  );
});

// Check 1 for the repository's ai/fixtures/** (module 09, LLM client specification): each `<task>/<scenarioId>/<attempt>.json` parses as
// LlmFixture and its match names its own path; index.json parses as LlmFixtureIndex. No directory yet means no files.
const llmDir = new URL('../../../ai/fixtures/', import.meta.url);
const llmFiles = existsSync(llmDir)
  ? readdirSync(llmDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.replaceAll('\\', '/'))
      .sort()
  : [];
const LLM_FIXTURE_PATH = /^([^/]+)\/([^/]+)\/[1-9][0-9]*\.json$/;

function readLlmFixture(file: string): unknown {
  return JSON.parse(readFileSync(new URL(file, llmDir), 'utf8'));
}

describe('LLM fixtures', () => {
  it.each(llmFiles.filter((file) => file !== 'index.json'))(
    '%s parses as LlmFixture and its match names its path',
    (file) => {
      const [, task, scenarioId] = LLM_FIXTURE_PATH.exec(file) ?? [];
      expect(task, `${file} is not <task>/<scenarioId>/<attempt>.json`).toBeDefined();
      const parsed = LlmFixture.safeParse(readLlmFixture(file));
      expect(parsed.error?.issues ?? []).toEqual([]);
      expect(parsed.data?.match).toMatchObject({ task, scenarioId });
    },
  );

  it.skipIf(!llmFiles.includes('index.json'))('index.json parses as LlmFixtureIndex', () => {
    const parsed = LlmFixtureIndex.safeParse(readLlmFixture('index.json'));
    expect(parsed.error?.issues ?? []).toEqual([]);
  });
});
