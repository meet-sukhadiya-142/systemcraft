import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXTURE_SCENARIO_PATTERN,
  fixtureIndexSchema,
  type LlmFixture,
  llmFixtureSchema,
  TASK_IDS,
  TASK_OUTPUT_SCHEMA,
  type TaskId,
} from '@systemcraft/domain';
import { textKey } from '../src/transports/fixture.js';

// `pnpm fixtures:new <task> <scenarioId> [--text "<requirement or question>"] [--status <status>]` (LLM-03): writes
// the next `ai/fixtures/<task>/<scenarioId>/<n>.json` as a skeleton that already validates against the task's output
// schema, and with --text maps that text to the scenario in index.json. Fixtures are synthetic answers the team
// writes; never paste a live model output into one.

const USAGE = `usage: pnpm fixtures:new <task> <scenarioId> [--text "<requirement or question>"] [--status ok|refused|incomplete|invalid|error]
  task: ${TASK_IDS.join(', ')}`;

const root = fileURLToPath(new URL('../../fixtures/', import.meta.url));

function fail(message: string): never {
  process.stderr.write(`✗ ${message}\n${USAGE}\n`);
  process.exit(2);
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) fail(`${name} needs a value`);
  args.splice(index, 2);
  return value;
}

/** A minimal answer that already validates, for the author to fill in. */
const SKELETONS: Record<TaskId, unknown> = {
  extract: {
    domain: 'generic',
    summary: 'Describe the requirement in one line',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  },
  topology: { nodes: [], edges: [] },
  advisor_plan: { intent: 'out_of_scope', steps: [] },
  advisor_answer: { claimIds: [], prosCons: [], notes: [] },
  report: { claimIds: [], prosCons: [], notes: [] },
  draft_explain: { claimIds: [], prosCons: [], notes: [] },
  architect_explain: { claimIds: [], prosCons: [], notes: [] },
  architect_moves: { moves: [] },
  review: { findings: [] },
};

const args = process.argv.slice(2);
const text = option(args, '--text');
const status = (option(args, '--status') ?? 'ok') as LlmFixture['status'];
const [task, scenarioId, ...rest] = args;
if (!task || !scenarioId || rest.length > 0) fail('give a task and a scenario ID');
if (!(TASK_IDS as readonly string[]).includes(task)) fail(`unknown task "${task}"`);
if (!FIXTURE_SCENARIO_PATTERN.test(scenarioId))
  fail('scenario IDs use letters, digits, _ . and - only');
if (!['ok', 'refused', 'incomplete', 'invalid', 'error'].includes(status))
  fail(`unknown status "${status}"`);

const dir = join(root, task, scenarioId);
const taken = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).length : 0;
const attempt = taken + 1;
const fixture = llmFixtureSchema.parse({
  description: `Synthetic ${task} answer for ${scenarioId} (attempt ${attempt}): say what case it stands for.`,
  match: { task, scenarioId, promptVersion: `${task}@v1` },
  status,
  response: status === 'ok' || status === 'invalid' ? SKELETONS[task as TaskId] : null,
  usage: { inputTokens: 0, outputTokens: 0 },
});
if (status === 'ok' && !TASK_OUTPUT_SCHEMA[task as TaskId].safeParse(fixture.response).success) {
  fail('the skeleton does not validate; report this as a bug');
}
mkdirSync(dir, { recursive: true });
const file = join(dir, `${attempt}.json`);
writeFileSync(file, `${JSON.stringify(fixture, null, 2)}\n`);
process.stdout.write(`✓ wrote ai/fixtures/${task}/${scenarioId}/${attempt}.json\n`);

if (text !== undefined) {
  const indexFile = join(root, 'index.json');
  const index = existsSync(indexFile)
    ? fixtureIndexSchema.parse(JSON.parse(readFileSync(indexFile, 'utf8')))
    : {};
  const key = textKey(text);
  const current = Object.hasOwn(index, key) ? index[key] : undefined;
  if (current && current !== scenarioId) fail(`that text already maps to scenario "${current}"`);
  index[key] = scenarioId;
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(indexFile, `${JSON.stringify(sorted, null, 2)}\n`);
  process.stdout.write(`✓ index.json: ${key.slice(0, 17)}… → ${scenarioId}\n`);
}
process.stdout.write(
  `  Edit the description and response, match the pipeline's prompt version, then run the llm tests.\n`,
);
