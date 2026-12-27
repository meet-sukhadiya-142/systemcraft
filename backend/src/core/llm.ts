import { styleText } from 'node:util';
import { AI_EFFORTS, aiEffortSchema, type AiEffort } from '@systemcraft/domain';
import {
  checkConnection,
  createLlmClient,
  createMemoryBudget,
  NEXT_STEP,
  OUTPUT_CAPS,
  PRESETS,
  PROFILES,
  TASKS,
  type Task,
} from '@systemcraft/llm';
import { ConfigError, providerConfig, readLlmEnv } from './config/env.js';

// `pnpm llm:check` and `pnpm llm:try` (image: `node dist/core/llm.js check|try`). Reads only APP_ENV and LLM_*.
//   check                          free: GET /v1/models, then every routed model against the list
//   try "<prompt>" [--task <t>] [--max-tokens <n>] [--system "<text>"]   one paid call through the client
// Never prints the key; prints the origin only when it is the preset's public one.

const USAGE = `usage: llm check
       llm try "<prompt>" [--task ${TASKS.join('|')}] [--effort ${AI_EFFORTS.join('|')}] [--max-tokens <n>] [--system "<text>"]`;

const out = (line = '') => process.stdout.write(`${line}\n`);
const ok = (text: string) => styleText('green', `✓ ${text}`);
const bad = (text: string) => styleText('red', `✗ ${text}`);
const warn = (text: string) => styleText('yellow', `! ${text}`);
const dim = (text: string) => styleText('dim', text);
const row = (label: string, value: string) => out(`  ${label.padEnd(12)} ${value}`);
const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(6)}`;

function fail(lines: string[], code = 1): never {
  for (const line of lines) process.stderr.write(`${bad(line)}\n`);
  process.exit(code);
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) fail([`${name} needs a value`, USAGE], 2);
  args.splice(index, 2);
  return value;
}

const [command, ...args] = process.argv.slice(2);
if (command !== 'check' && command !== 'try') fail([USAGE], 2);

let config: ReturnType<typeof readLlmEnv>;
try {
  config = readLlmEnv();
} catch (error) {
  if (error instanceof ConfigError) {
    fail(error.problems.map((p) => `${p.variable}: ${p.message} (rule ${p.rule})`));
  }
  throw error;
}
const { llm } = config;
const provider = providerConfig(llm);
if (!provider) {
  fail([
    'no live provider configured: set LLM_TRANSPORT=direct and LLM_API_KEY',
    `(and LLM_BASE_URL for LLM_PRESET=crest). See docs/SETUP-GUIDE.md "AI configuration".`,
  ]);
}

out(styleText('bold', `SystemCraft · LLM ${command}`));
row('APP_ENV', config.appEnv);
row('preset', llm.preset);
row(
  'endpoint',
  provider.baseUrl === PRESETS[llm.preset].baseUrl
    ? provider.baseUrl
    : dim('from LLM_BASE_URL (not shown)'),
);
row('token param', provider.tokenParam);
row(
  'CA bundle',
  provider.caFiles.length ? `${provider.caFiles.length} extra file(s)` : 'system roots',
);
out();

if (command === 'check') {
  const result = await checkConnection(provider);
  if (!result.ok) {
    const detail = [result.status && `HTTP ${result.status}`, result.code]
      .filter(Boolean)
      .join(', ');
    out(bad(`connection failed: ${result.reason}${detail ? ` (${detail})` : ''}`));
    out(`  ${NEXT_STEP[result.reason]}`);
    process.exit(1);
  }
  out(ok(`connected in ${result.latencyMs} ms · ${result.models.length} models listed`));
  const listed = new Set(result.models);
  const mark = (m: string | null) =>
    m === null ? dim('none') : listed.has(m) ? ok(m) : bad(`${m} (not listed)`);
  for (const effort of AI_EFFORTS) {
    out(styleText('bold', `  ${effort}`));
    for (const profile of PROFILES) {
      const { primary, fallback, reasoningEffort, outputCapFactor } =
        provider.efforts[effort][profile];
      const extras = [
        reasoningEffort ? `effort ${reasoningEffort}` : '',
        outputCapFactor && outputCapFactor !== 1 ? `cap ×${outputCapFactor}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      out(
        `    ${profile.padEnd(8)} ${mark(primary)}${extras ? dim(` ${extras}`) : ''}${fallback ? `  fallback ${mark(fallback)}` : ''}`,
      );
    }
  }
  out();
  out(
    `  available efforts: ${result.available.length ? result.available.join(', ') : dim('none')}`,
  );
  out(
    result.verified
      ? ok('routes verified')
      : warn(`routes not verified: ${result.missing.join(', ')} missing (set LLM_MODEL_ROUTES)`),
  );
  process.exit(result.verified ? 0 : 2);
}

const task = (option(args, '--task') ?? 'advisor_plan') as Task;
if (!TASKS.includes(task)) fail([`unknown task "${task}"`, USAGE], 2);
const maxTokensArg = option(args, '--max-tokens');
const maxOutputTokens = maxTokensArg === undefined ? undefined : Number(maxTokensArg);
if (maxOutputTokens !== undefined && !(Number.isInteger(maxOutputTokens) && maxOutputTokens > 0)) {
  fail(['--max-tokens must be a positive integer'], 2);
}
const system = option(args, '--system');
const effortArg = option(args, '--effort');
const effort: AiEffort = effortArg === undefined ? 'medium' : aiEffortSchema.parse(effortArg);
const prompt = args.join(' ').trim();
if (!prompt) fail(['a prompt is required', USAGE], 2);

const budget = createMemoryBudget(llm.budgetUsd ?? 10);
const client = createLlmClient({ provider, budget, appEnv: config.appEnv });
const result = await client.complete({
  task,
  effort,
  maxOutputTokens,
  messages: [
    ...(system ? [{ role: 'system' as const, content: system }] : []),
    { role: 'user', content: prompt },
  ],
});

row('task', `${task} (cap ${Math.min(maxOutputTokens ?? Infinity, OUTPUT_CAPS[task])} tokens)`);
row('model', result.model ?? dim('none'));
if (result.status === 'blocked') {
  out();
  out(bad(`blocked: ${result.code}`));
  process.exit(1);
}
row('reserved', usd(result.reservationMicroUsd));
if (result.status === 'error') {
  const { reason, status, code } = result.failure;
  const detail = [status && `HTTP ${status}`, code].filter(Boolean).join(', ');
  out();
  out(bad(`call failed: ${reason}${detail ? ` (${detail})` : ''} after ${result.latencyMs} ms`));
  out(`  ${NEXT_STEP[reason]}`);
  process.exit(1);
}
row('served by', result.servedModel ?? dim('not reported'));
row(
  'usage',
  result.usage
    ? `${result.usage.inputTokens} in / ${result.usage.outputTokens} out`
    : dim('not reported'),
);
row('cost', `${usd(result.costMicroUsd)} ${dim(`(${result.costSource})`)}`);
row('latency', `${result.latencyMs} ms`);
out();
out(
  result.status === 'ok'
    ? ok('answer')
    : warn(
        `${result.status} (${result.code}): ${result.status === 'incomplete' ? 'raise --max-tokens' : 'refused'}`,
      ),
);
out(result.text ?? dim('(no text)'));
process.exit(result.status === 'ok' ? 0 : 1);
