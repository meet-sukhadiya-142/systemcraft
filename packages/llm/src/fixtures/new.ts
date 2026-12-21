import {
  isSlug,
  LLM_OUTPUT_SCHEMAS,
  LlmFixture,
  TASK_OUTPUT_SCHEMA,
  TaskId,
  type LlmOutputSchemaName,
} from '@systemcraft/domain';

// `pnpm fixtures:new <task> <scenarioId>` (DEV-3 E3-D1-03): writes fixtures/llm/<task>/<scenarioId>/1.json, a skeleton
// that already parses as LlmFixture with the task's output schema. It never overwrites a file.

/** The smallest valid output per schema; the author replaces it with the scenario's synthetic answer. */
const EMPTY_OUTPUT: Readonly<Record<LlmOutputSchemaName, unknown>> = {
  RequirementSpec: {
    domain: 'generic',
    summary: '',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  },
  TopologyProposal: { nodes: [], edges: [] },
  AdvisorPlan: { intent: 'out_of_scope', steps: [] },
  ClaimSet: { claimIds: [], prosCons: [], notes: [] },
  MovePlan: { moves: [] },
  ReviewFindings: { findings: [] },
};

export type FixtureFiles = {
  exists(relativePath: string): boolean;
  write(relativePath: string, text: string): void;
};

export type FixturesNewResult = { ok: true; path: string } | { ok: false; error: string };

export function fixtureSkeleton(task: TaskId, scenarioId: string): LlmFixture {
  const schema = TASK_OUTPUT_SCHEMA[task];
  return LlmFixture.parse({
    match: { task, scenarioId, promptVersion: `${task}@v1` },
    status: 'ok',
    response: LLM_OUTPUT_SCHEMAS[schema].parse(EMPTY_OUTPUT[schema]),
    usage: { inputTokens: 0, outputTokens: 0 },
  });
}

export function fixturesNew(args: readonly string[], files: FixtureFiles): FixturesNewResult {
  const [task, scenarioId, ...extra] = args;
  if (task === undefined || scenarioId === undefined || extra.length > 0) {
    return { ok: false, error: 'Usage: pnpm fixtures:new <task> <scenarioId>' };
  }
  const parsedTask = TaskId.safeParse(task);
  if (!parsedTask.success) {
    return {
      ok: false,
      error: `Unknown task '${task}'; expected one of ${TaskId.options.join(', ')}`,
    };
  }
  if (!isSlug(scenarioId)) {
    return { ok: false, error: `Scenario ID '${scenarioId}' is not a slug [a-z][a-z0-9_-]{0,39}` };
  }
  const path = `${parsedTask.data}/${scenarioId}/1.json`;
  if (files.exists(path)) {
    return { ok: false, error: `fixtures/llm/${path} already exists; it is never overwritten` };
  }
  files.write(path, `${JSON.stringify(fixtureSkeleton(parsedTask.data, scenarioId), null, 2)}\n`);
  return { ok: true, path: `fixtures/llm/${path}` };
}
