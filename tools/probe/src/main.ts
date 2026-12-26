import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  createDirectTransport,
  parseRoutesOverride,
  PRESET_NAMES,
  presetDefaults,
  type PresetName,
  type ProviderConfig,
  readModelInfo,
} from '@systemcraft/llm';
import { dryRunAttribution, dryRunRates, dryRunTransport } from './dry-run.js';
import { ProbeRefused, runProbe } from './probe.js';

// `pnpm probe [--dry-run] [--mapping <file>] [--out <file>]` (module 09 LLM-04). Needs APP_ENV=spike. Live runs read
// LLM_PRESET, LLM_BASE_URL, LLM_API_KEY, LLM_CA_BUNDLE, LLM_TOKEN_PARAM and LLM_MODEL_ROUTES like the server; the
// report is written under the git-ignored evidence/ folder and holds no prompt, response, key or identifier.
// Running it live spends the shared budget: only with the team's explicit go-ahead (AGENTS.md).

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
};
const dryRun = args.includes('--dry-run');
const root = resolve(import.meta.dirname, '../../..');
const out = resolve(root, flag('--out') ?? 'evidence/release/probe-report.json');
const env = process.env;
const preset = (env['LLM_PRESET'] ?? 'crest') as PresetName;
if (!PRESET_NAMES.includes(preset)) throw new Error('LLM_PRESET must be crest or openai');
const routes = env['LLM_MODEL_ROUTES'] ? parseRoutesOverride(env['LLM_MODEL_ROUTES']) : {};
if (routes === null) throw new Error('LLM_MODEL_ROUTES is not valid route JSON');
const defaults = presetDefaults(preset, {
  ...(env['LLM_BASE_URL'] ? { baseUrl: env['LLM_BASE_URL'] } : {}),
  ...(env['LLM_TOKEN_PARAM'] === 'max_tokens' || env['LLM_TOKEN_PARAM'] === 'max_completion_tokens'
    ? { tokenParam: env['LLM_TOKEN_PARAM'] }
    : {}),
  routes,
});
const provider: ProviderConfig = {
  preset,
  baseUrl: defaults.baseUrl ?? 'https://dry-run.invalid',
  apiKey: env['LLM_API_KEY'] ?? '',
  tokenParam: defaults.tokenParam,
  efforts: defaults.efforts,
  caFiles: (env['LLM_CA_BUNDLE'] ?? '')
    .split(',')
    .filter(Boolean)
    .map((f) => resolve(root, f.trim())),
  checkTimeoutMs: 10_000,
  requestTimeoutMs: 60_000,
};
if (!dryRun && (!provider.apiKey || !defaults.baseUrl)) {
  throw new Error(
    'A live probe needs LLM_API_KEY (and LLM_BASE_URL for crest); use --dry-run without them',
  );
}

const mappingFile = flag('--mapping');
const mapping = mappingFile
  ? new Map(
      Object.entries(
        JSON.parse(readFileSync(resolve(root, mappingFile), 'utf8')) as Record<string, string>,
      ),
    )
  : null;

try {
  const report = await runProbe({
    appEnv: env['APP_ENV'] ?? 'local',
    preset,
    provider,
    mode: dryRun ? 'dry_run' : 'live',
    transport: dryRun ? dryRunTransport(preset) : createDirectTransport(provider),
    ...(dryRun ? { rates: dryRunRates() } : {}),
    attribution: dryRun
      ? dryRunAttribution
      : async () => {
          const info = (await readModelInfo(provider)) ?? mapping;
          return info ? (modelId: string) => info.get(modelId) ?? null : null;
        },
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${report.mode} probe: ${report.status}\n`);
  for (const c of report.candidates) {
    process.stdout.write(
      `  ${c.profile.padEnd(8)} ${c.model.padEnd(28)} ${c.verdict}${c.prompts ? ` · ${c.schemaValid}/${c.prompts} valid` : ''}${c.planted ? ` · planted ${c.planted.found}/${c.planted.of}` : ''}\n`,
    );
  }
  process.stdout.write(
    `  spend ${report.spend.committedMicroUsd} µUSD of ${report.spend.capMicroUsd} in ${report.spend.calls} call(s) → ${out}\n`,
  );
} catch (error) {
  if (error instanceof ProbeRefused) {
    process.stderr.write(`✗ ${error.message}\n`);
    process.exit(2);
  }
  throw error;
}
