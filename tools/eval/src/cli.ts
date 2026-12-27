import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiEffortSchema, type AiEffort } from '@systemcraft/domain';
import { EvalClient, signUpEvalUser } from './ai/client.js';
import { EvalDb } from './ai/db.js';
import { writeReport, type RunRecord } from './ai/report.js';
import { runCases } from './ai/runner.js';
import { loadSpec } from './ai/spec.js';

// `pnpm --filter @systemcraft/eval eval …` (root alias `pnpm eval`). Module 18 §2.6: the AI-accuracy run
// goes through the real API; `eval report` rebuilds a report from stored results with no network.

const args = process.argv.slice(2);
const command = args[0];

function flags(list: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i]!;
    if (!a.startsWith('--')) continue;
    const next = list[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i += 1;
    } else out[a.slice(2)] = true;
  }
  return out;
}

const need = (f: Record<string, string | true>, key: string): string => {
  const v = f[key];
  if (typeof v !== 'string') throw new Error(`--${key} is required`);
  return v;
};

const DURATIONS: Record<string, string> = {
  draft: 'jobs.draft.maxDurationSec',
  advise: 'jobs.advise.maxDurationSec',
  review: 'jobs.review.maxDurationSec',
  architect: 'jobs.architect.maxDurationSec',
};

const spec = loadSpec();

// `pnpm --filter` runs scripts with the package dir as CWD; paths the spec roots at the repository root
// (evidence/…) resolve from here.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fromRoot = (p: string) => resolve(repoRoot, p);

async function main() {
  if (command === 'report') {
    const f = flags(args.slice(1));
    // --run dirA,dirB,… merges runs: the record of the LATER run wins per (caseId, effort, repeat).
    const dirs = need(f, 'run')
      .split(',')
      .map((s) => fromRoot(s.trim()));
    const summary = writeReport(dirs, spec.scoring);
    console.log(
      `report.md and summary.json written to ${dirs[dirs.length - 1]} (${summary.cells.length} cells${summary.superseded.length > 0 ? `, ${summary.superseded.length} superseded` : ''})`,
    );
    return;
  }
  if (command !== 'ai') {
    throw new Error(
      'Usage: eval ai --base-url <url> --db-url <pg> --efforts <list> --cases <ids|all> --repeat <k> --cap-usd <x> --workspace-quota-usd <y> [--out <dir>] [--dry-run] [--allow-env]\n' +
        '       eval report --run <dir>[,<dir>…]',
    );
  }

  const f = flags(args.slice(1));
  const baseUrl = need(f, 'base-url').replace(/\/$/, '');
  const dbUrl = need(f, 'db-url');
  const efforts = need(f, 'efforts')
    .split(',')
    .map((e) => aiEffortSchema.parse(e.trim())) as AiEffort[];
  const wanted = need(f, 'cases');
  const repeat = Number(need(f, 'repeat'));
  const capUsd = Number(need(f, 'cap-usd'));
  const workspaceQuotaUsd = Number(need(f, 'workspace-quota-usd'));
  if (!Number.isInteger(repeat) || repeat < 1)
    throw new Error('--repeat must be a positive integer');

  const cases =
    wanted === 'all'
      ? spec.cases.cases
      : spec.cases.cases.filter((c) =>
          wanted
            .split(',')
            .map((s) => s.trim())
            .includes(c.id),
        );
  const missing = wanted
    .split(',')
    .map((s) => s.trim())
    .filter((id) => wanted !== 'all' && !cases.some((c) => c.id === id));
  if (missing.length > 0) throw new Error(`unknown cases: ${missing.join(', ')}`);

  const startedAt = new Date().toISOString();
  const tag = startedAt.replace(/[:.]/g, '-').replace('Z', 'Z');
  // `pnpm --filter` runs scripts with the package dir as CWD; evidence always belongs to the repo root.
  const outDir =
    typeof f['out'] === 'string'
      ? fromRoot(f['out'])
      : join(repoRoot, `evidence/eval/runs/${tag}-ai`);

  // 1 · The deployment must be a local one; a live/preview env is refused unless --allow-env.
  const probe = new EvalClient({ baseUrl, cookie: '' });
  const meta = await probe.meta();
  if (meta.appEnv !== 'local' && f['allow-env'] !== true) {
    throw new Error(
      `refusing to evaluate appEnv "${meta.appEnv}" (only "local" is safe; pass --allow-env to override)`,
    );
  }
  const origin = meta.aiMode === 'live' ? 'live' : 'fixture';

  // 2 · One fresh user, its session cookie, and the workspace quota the ledger enforces.
  const cookie = await signUpEvalUser(baseUrl, `run-${Date.now().toString(36)}`);
  const client = new EvalClient({ baseUrl, cookie });
  const { workspaceId } = await client.me();
  const db = new EvalDb(dbUrl);
  try {
    await db.setWorkspaceQuotaUsd(workspaceId, workspaceQuotaUsd);

    // Per-kind timeout: the workspace's `jobs.<kind>.maxDurationSec` deadline + 60s margin.
    const values = await client.workspaceSettings(workspaceId);
    const timeoutMs = Object.fromEntries(
      Object.entries(DURATIONS).map(([kind, key]) => [
        kind,
        (typeof values[key] === 'number' ? (values[key] as number) : 60) * 1000 + 60_000,
      ]),
    );

    mkdirSync(outDir, { recursive: true });
    const run: RunRecord = {
      startedAt,
      baseUrl,
      appEnv: meta.appEnv,
      aiMode: meta.aiMode,
      origin,
      buildSha: meta.build.sha,
      versions: meta.versions,
      digests: meta.digests,
      aiEfforts: meta.aiEfforts,
      casesVersion: spec.cases.version,
      scoringVersion: spec.scoring.version,
      set: spec.cases.set,
      setNote: spec.cases.note,
      efforts,
      repeat,
      capUsd,
      workspaceQuotaUsd,
      workspaceId,
      ledgerTotalMicroUsd: null,
      stoppedByBudget: false,
    };
    writeFileSync(join(outDir, 'run.json'), JSON.stringify(run, null, 2));

    console.log(
      `eval ai → ${outDir} (${cases.length} cases × ${efforts.length} efforts × ${repeat})`,
    );
    const done = await runCases({
      client,
      db,
      spec,
      outDir,
      efforts,
      cases,
      repeat,
      capUsd,
      workspaceQuotaUsd,
      workspaceId,
      timeoutMs,
      dryRun: f['dry-run'] === true,
    });
    writeFileSync(
      join(outDir, 'run.json'),
      JSON.stringify(
        {
          ...run,
          ledgerTotalMicroUsd: done.ledgerTotalMicroUsd,
          stoppedByBudget: done.stoppedByBudget,
        },
        null,
        2,
      ),
    );
    const summary = writeReport([outDir], spec.scoring);
    for (const r of summary.notRun)
      console.log(`  ${r.caseId} × ${r.effort} #${r.repeat}: ${r.outcome}`);
    console.log(
      `done: ${summary.cells.length} scored cells, ${summary.notRun.length} not run; report at ${join(outDir, 'report.md')}`,
    );
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
