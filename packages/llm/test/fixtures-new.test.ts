import { describe, expect, it } from 'vitest';
import { LlmFixture, TASK_IDS } from '@systemcraft/domain';
import { fixturesNew, type FixtureFiles } from '../src/fixtures/new.js';

function memoryFiles(existing: string[] = []): FixtureFiles & { written: Map<string, string> } {
  const written = new Map<string, string>();
  return {
    written,
    exists: (path) => existing.includes(path) || written.has(path),
    write: (path, text) => {
      written.set(path, text);
    },
  };
}

describe('pnpm fixtures:new (E3-D1-03)', () => {
  it.each(TASK_IDS)(
    'writes a %s skeleton that parses as LlmFixture with the task schema',
    (task) => {
      const files = memoryFiles();
      expect(fixturesNew([task, 'new-case'], files)).toEqual({
        ok: true,
        path: `fixtures/llm/${task}/new-case/1.json`,
      });
      const text = files.written.get(`${task}/new-case/1.json`) ?? '';
      const fixture = LlmFixture.parse(JSON.parse(text));
      expect(fixture.match).toEqual({ task, scenarioId: 'new-case', promptVersion: `${task}@v1` });
      expect(text.endsWith('}\n')).toBe(true);
    },
  );

  it('refuses to overwrite an existing fixture', () => {
    const files = memoryFiles(['extract/flash-sale/1.json']);
    expect(fixturesNew(['extract', 'flash-sale'], files)).toMatchObject({
      ok: false,
      error: expect.stringContaining('already exists'),
    });
    expect(files.written.size).toBe(0);
  });

  it('rejects an unknown task, a non-slug scenario ID and missing arguments', () => {
    const files = memoryFiles();
    expect(fixturesNew(['extrakt', 'x'], files)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Unknown task 'extrakt'"),
    });
    expect(fixturesNew(['extract', 'Flash Sale'], files)).toMatchObject({
      ok: false,
      error: expect.stringContaining('not a slug'),
    });
    expect(fixturesNew(['extract'], files)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Usage'),
    });
    expect(files.written.size).toBe(0);
  });
});
