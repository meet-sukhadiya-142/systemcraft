import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fixtureIndexSchema,
  llmFixtureSchema,
  TASK_IDS,
  TASK_OUTPUT_SCHEMA,
  type TaskId,
} from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';

// CONTRACTS §10 check 1 over ai/fixtures (LLM-03): every fixture parses as an `LlmFixture` filed under its own task
// and scenario; `ok` answers validate with the task's output schema and `invalid` ones deliberately do not; attempts
// are numbered from 1 without gaps; the index names only scenarios that exist.

const root = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const isDir = (path: string) => statSync(path).isDirectory();
const tasks = readdirSync(root).filter((name) => isDir(join(root, name)));

const files = tasks.flatMap((task) =>
  readdirSync(join(root, task))
    .filter((scenario) => isDir(join(root, task, scenario)))
    .flatMap((scenario) =>
      readdirSync(join(root, task, scenario)).map((file) => ({ task, scenario, file })),
    ),
);

describe('fixture library (ai/fixtures)', () => {
  it('covers extract, topology and advisor_plan, and only known tasks', () => {
    expect(tasks.every((t) => (TASK_IDS as readonly string[]).includes(t))).toBe(true);
    expect(tasks).toEqual(expect.arrayContaining(['extract', 'topology', 'advisor_plan']));
  });

  it.each(files.map((f) => [`${f.task}/${f.scenario}/${f.file}`, f] as const))(
    '%s is a valid fixture for its path',
    (_name, { task, scenario, file }) => {
      expect(file).toMatch(/^[1-9]\d*\.json$/);
      const raw: unknown = JSON.parse(readFileSync(join(root, task, scenario, file), 'utf8'));
      const fixture = llmFixtureSchema.parse(raw);
      expect(fixture.match).toMatchObject({ task, scenarioId: scenario });
      expect(fixture.match.promptVersion).toMatch(new RegExp(`^${task}@v\\d+$`));
      const output = TASK_OUTPUT_SCHEMA[task as TaskId].safeParse(fixture.response);
      if (fixture.status === 'ok') expect(output.error?.issues).toBeUndefined();
      if (fixture.status === 'invalid') expect(output.success).toBe(false);
    },
  );

  it('numbers the attempts of each scenario from 1 without gaps', () => {
    const byScenario = new Map<string, number[]>();
    for (const { task, scenario, file } of files) {
      const key = `${task}/${scenario}`;
      byScenario.set(key, [...(byScenario.get(key) ?? []), Number.parseInt(file, 10)]);
    }
    for (const [key, attempts] of byScenario) {
      const sorted = [...attempts].sort((a, b) => a - b);
      expect([key, sorted]).toEqual([key, sorted.map((_, i) => i + 1)]);
    }
  });

  it('covers every status the client distinguishes, and missing usage', () => {
    const statuses = new Set<string>();
    let missingUsage = false;
    for (const { task, scenario, file } of files) {
      const fixture = llmFixtureSchema.parse(
        JSON.parse(readFileSync(join(root, task, scenario, file), 'utf8')),
      );
      statuses.add(fixture.status);
      if (fixture.status === 'ok' && fixture.usage === null) missingUsage = true;
    }
    expect([...statuses].sort()).toEqual(['incomplete', 'invalid', 'ok', 'refused']);
    expect(missingUsage).toBe(true);
  });

  it('index.json maps lookup keys only to scenarios that exist', () => {
    const index = fixtureIndexSchema.parse(
      JSON.parse(readFileSync(join(root, 'index.json'), 'utf8')),
    );
    const scenarios = new Set(files.map((f) => f.scenario));
    for (const scenario of Object.values(index))
      expect(scenarios.has(scenario), scenario).toBe(true);
    // A default per kind would answer arbitrary prompts with a canned fixture; the library has none (GD-8).
    expect(Object.keys(index).some((key) => key.endsWith(':default'))).toBe(false);
  });
});
