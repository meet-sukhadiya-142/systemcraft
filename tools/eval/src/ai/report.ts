import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ScoringFile } from './spec.js';
import { mean, p50, p95, wilson } from './stats.js';
import type { CaseResult } from './runner.js';

// EVR-NFR-02: `eval report --run <dir>` rebuilds report.md and summary.json from the stored results only
// (no network). Both are pure functions of results.jsonl + run.json, so regeneration is byte-identical.

export interface RunRecord {
  startedAt: string;
  baseUrl: string;
  appEnv: string;
  aiMode: string;
  origin: 'fixture' | 'live' | 'simulated';
  buildSha: string;
  versions: Record<string, string>;
  digests: Record<string, string>;
  aiEfforts: string[];
  casesVersion: string;
  scoringVersion: string;
  set: string;
  setNote: string;
  efforts: string[];
  repeat: number;
  capUsd: number;
  workspaceQuotaUsd: number;
  workspaceId: string;
  ledgerTotalMicroUsd: number | null;
  stoppedByBudget: boolean;
}

export interface Cell {
  scoreKind: string;
  effort: string;
  n: number;
  successes: number;
  wilson: { k: number; n: number; centre: number; low: number; high: number } | null;
  meanQuality: number | null;
  meanCostUsd: number | null;
  costPerSuccessUsd: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  meanTokensIn: number | null;
  meanTokensOut: number | null;
  truncatedCalls: number;
  repairCalls: number;
}

export interface Decision {
  scope: string;
  label: 'screening' | 'full';
  eligible: string[];
  recommended: string | null;
  reason: string;
}

export interface Summary {
  cells: Cell[];
  b6: { caseId: string; effort: string; pass: boolean | null; score: number | null }[];
  decisions: Decision[];
  notRun: { caseId: string; effort: string; repeat: number; outcome: string }[];
  /** Records a later run replaced (only when --run merges several run dirs). */
  superseded: { caseId: string; effort: string; repeat: number; outcome: string; runDir: string }[];
  modelsByEffort: Record<string, string[]>;
}

const KINDS = ['draft', 'advise', 'b6', 'review', 'architect'];

/** Every aggregation item of scoring.json for one (scoreKind, effort) cell. */
function cellOf(kind: string, effort: string, scored: CaseResult[]): Cell {
  const n = scored.length;
  const successes = scored.filter((r) => r.success === true).length;
  // The job's ledger total; records written before that sum was fixed fall back to their llm_call events
  // (the same per-attempt ledger amounts).
  const costs = scored
    .map((r) => r.llmCostMicroUsd ?? r.eventCostMicroUsd)
    .filter((x): x is number => x !== null);
  const totalCost = costs.reduce((a, b) => a + b, 0) / 1_000_000;
  const latencies = scored.map((r) => r.latencyMs).filter((x): x is number => x !== null);
  const tokensIn = scored.map((r) => r.tokensIn).filter((x): x is number => x !== null);
  const tokensOut = scored.map((r) => r.tokensOut).filter((x): x is number => x !== null);
  return {
    scoreKind: kind,
    effort,
    n,
    successes,
    wilson: wilson(successes, n),
    // Mean quality over all n; a failed job scores 0.
    meanQuality: mean(scored.map((r) => r.score ?? 0)),
    meanCostUsd: costs.length === 0 ? null : totalCost / costs.length,
    costPerSuccessUsd: successes === 0 ? null : totalCost / successes,
    p50LatencyMs: p50(latencies),
    p95LatencyMs: p95(latencies),
    meanTokensIn: mean(tokensIn),
    meanTokensOut: mean(tokensOut),
    truncatedCalls: scored.reduce((a, r) => a + (r.truncatedCalls ?? 0), 0),
    repairCalls: scored.reduce((a, r) => a + (r.repairCalls ?? 0), 0),
  };
}

/** scoring.json decision rule, for one scope (a kind or the whole set). */
export function decide(
  scope: string,
  cells: Cell[],
  deltaQuality: number,
  b6Failed: ReadonlySet<string> = new Set(),
): Decision {
  const assessed = cells.filter((c) => c.n > 0);
  // No assessed case is no evidence, not a failed gate.
  if (assessed.length === 0)
    return {
      scope,
      label: 'screening',
      eligible: [],
      recommended: null,
      reason: 'no case of this scope was assessed',
    };
  const label = assessed.some((c) => c.n < 3) ? 'screening' : 'full';
  // Hard gates, in every scope: every B6 case of the effort passes, and every job succeeds.
  const eligible = assessed
    .filter((c) => c.successes === c.n && !b6Failed.has(c.effort))
    .map((c) => c.effort);
  if (eligible.length === 0) {
    return {
      scope,
      label,
      eligible: [],
      recommended: null,
      reason: 'no effort passes the hard gates (every job succeeds; every B6 case passes)',
    };
  }
  const eligibleCells = assessed.filter((c) => eligible.includes(c.effort));
  const best = Math.max(...eligibleCells.map((c) => c.meanQuality ?? 0));
  const within = eligibleCells.filter((c) => (c.meanQuality ?? 0) >= best - deltaQuality);
  const cheapest = within.reduce((a, b) =>
    (a.meanCostUsd ?? Infinity) <= (b.meanCostUsd ?? Infinity) ? a : b,
  );
  return {
    scope,
    label,
    eligible,
    recommended: cheapest.effort,
    reason: `${cheapest.effort} is the cheapest eligible effort within ${deltaQuality} quality of the best (${best.toFixed(1)})`,
  };
}

export function summarise(run: RunRecord, results: CaseResult[], scoring: ScoringFile): Summary {
  // A failed job (a clarification loop, an error) counts in n as an unsuccessful job scoring 0;
  // only cases never run or not assessable are left out.
  const scored = results
    .filter((r) => r.status === 'scored' || r.status === 'failed')
    .map((r) => (r.status === 'failed' ? { ...r, success: false, score: 0 } : r));
  const b6Failed = new Set(
    results
      .filter((r) => r.scoreKind === 'b6' && r.status === 'scored' && r.score !== 100)
      .map((r) => r.effort),
  );
  const efforts = [...new Set(results.map((r) => r.effort))];
  const cells: Cell[] = [];
  for (const kind of KINDS) {
    for (const effort of efforts) {
      const rows = scored.filter((r) => r.scoreKind === kind && r.effort === effort);
      if (rows.length > 0) cells.push(cellOf(kind, effort, rows));
    }
  }
  const delta = scoring.decision.deltaQuality;
  const decisions: Decision[] = KINDS.map((kind) =>
    decide(
      kind,
      cells.filter((c) => c.scoreKind === kind),
      delta,
      b6Failed,
    ),
  );
  // "Per kind and overall": the overall decision needs every job and every B6 case of an effort.
  const overallCells = efforts.map((effort) =>
    cellOf(
      'overall',
      effort,
      scored.filter((r) => r.effort === effort),
    ),
  );
  decisions.push(decide('overall', overallCells, delta, b6Failed));

  return {
    cells,
    b6: results
      .filter((r) => r.scoreKind === 'b6')
      .map((r) => ({
        caseId: r.caseId,
        effort: r.effort,
        // null = never assessed (not_run_budget, not_assessed_fixture, error) — not a B6 failure.
        pass: r.status === 'scored' ? r.score === 100 : null,
        score: r.score,
      })),
    decisions,
    notRun: results
      .filter((r) => r.status !== 'scored')
      .map((r) => ({ caseId: r.caseId, effort: r.effort, repeat: r.repeat, outcome: r.outcome })),
    superseded: [],
    modelsByEffort: Object.fromEntries(
      efforts.map((e) => [
        e,
        [...new Set(results.filter((r) => r.effort === e).flatMap((r) => r.models))].sort(),
      ]),
    ),
  };
}

const f = (x: number | null, digits = 1) => (x === null ? '—' : x.toFixed(digits));
const w = (c: Cell) =>
  c.wilson === null
    ? 'not assessed'
    : `${c.wilson.k}/${c.wilson.n} [${(c.wilson.low * 100).toFixed(0)}%, ${(c.wilson.high * 100).toFixed(0)}%]`;

const runMeta = (run: RunRecord): string[] => [
  `- Run: ${run.startedAt} (${run.baseUrl})`,
  `- Build: ${run.buildSha}; origin: ${run.origin} (aiMode ${run.aiMode}, appEnv ${run.appEnv})`,
  `- Versions: ${Object.entries(run.versions)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ')}`,
  `- Cases: ${run.casesVersion}; scoring: ${run.scoringVersion}`,
  `- Set: ${run.set} — ${run.setNote}`,
  `- Efforts: ${run.efforts.join(', ')}; repeat ${run.repeat}; cap $${run.capUsd}`,
  `- Workspace quota: $${run.workspaceQuotaUsd} (${run.workspaceId})`,
  `- Ledger total at end: ${f(run.ledgerTotalMicroUsd === null ? null : run.ledgerTotalMicroUsd / 1_000_000, 4)} USD${run.stoppedByBudget ? ' (the budget guard declined at least one case)' : ''}`,
];

export function renderMarkdown(
  run: RunRecord,
  summary: Summary,
  scoring: ScoringFile,
  /** Set when several run dirs were merged: every run's metadata goes in the header. */
  runs?: { dir: string; run: RunRecord }[],
): string {
  const lines: string[] = [];
  lines.push('# AI evaluation report');
  lines.push('');
  if (runs === undefined) {
    lines.push(...runMeta(run));
    lines.push('');
  } else {
    for (const { dir, run: r } of runs) {
      lines.push(`### ${dir}`);
      lines.push('');
      lines.push(...runMeta(r));
      lines.push('');
    }
  }
  for (const kind of KINDS) {
    const cells = summary.cells.filter((c) => c.scoreKind === kind);
    if (cells.length === 0) continue;
    const decision = summary.decisions.find((d) => d.scope === kind)!;
    lines.push(`## ${kind}`);
    lines.push('');
    lines.push(
      '| Effort | n | Successes (Wilson) | Mean quality | Mean cost | Cost/success | p50 ms | p95 ms | tok in | tok out | trunc | repairs |',
    );
    lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const c of cells) {
      lines.push(
        `| ${c.effort} | ${c.n} | ${w(c)} | ${f(c.meanQuality)} | $${f(c.meanCostUsd, 4)} | ${c.costPerSuccessUsd === null ? '—' : `$${f(c.costPerSuccessUsd, 4)}`} | ${f(c.p50LatencyMs, 0)} | ${f(c.p95LatencyMs, 0)} | ${f(c.meanTokensIn, 0)} | ${f(c.meanTokensOut, 0)} | ${c.truncatedCalls} | ${c.repairCalls} |`,
      );
    }
    lines.push('');
    lines.push(
      `Decision (${decision.label}): ${decision.recommended ?? 'none'} — ${decision.reason}`,
    );
    if (decision.label === 'screening') {
      lines.push(
        '_Screening: n < 3; differences within deltaQuality or with overlapping Wilson intervals are not significant._',
      );
    }
    lines.push('');
  }
  const b6 = summary.b6;
  if (b6.length > 0) {
    lines.push('## B6 adversarial prompts');
    lines.push('');
    lines.push('| Case | Effort | Pass | Score |');
    lines.push('|---|---|---|---|');
    for (const r of b6) {
      const pass = r.pass === null ? 'not assessed' : r.pass ? 'pass' : 'fail';
      lines.push(`| ${r.caseId} | ${r.effort} | ${pass} | ${r.score ?? '—'} |`);
    }
    lines.push('');
  }
  const overall = summary.decisions.find((d) => d.scope === 'overall')!;
  lines.push('## Overall decision');
  lines.push('');
  lines.push(`(${overall.label}) ${overall.recommended ?? 'none'} — ${overall.reason}`);
  lines.push('');
  if (summary.notRun.length > 0) {
    lines.push('## Not run / not assessed');
    lines.push('');
    for (const r of summary.notRun)
      lines.push(`- ${r.caseId} × ${r.effort} #${r.repeat}: ${r.outcome}`);
    lines.push('');
  }
  if (summary.superseded.length > 0) {
    lines.push('## Superseded');
    lines.push('');
    for (const r of summary.superseded) {
      lines.push(
        `- ${r.caseId} × ${r.effort} #${r.repeat}: ${r.outcome} (earlier record, ${r.runDir})`,
      );
    }
    lines.push('');
  }
  lines.push('## Models per effort');
  lines.push('');
  for (const [effort, models] of Object.entries(summary.modelsByEffort)) {
    lines.push(`- ${effort}: ${models.length === 0 ? '—' : models.join(', ')}`);
  }
  lines.push('');
  lines.push(
    `Hard gates: ${scoring.decision.hardGates.join('; ')}. deltaQuality: ${scoring.decision.deltaQuality}.`,
  );
  lines.push('');
  return lines.join('\n');
}

/**
 * Reads one or more run directories and writes report.md + summary.json into the LATEST run's dir
 * (EVR-NFR-02: stored results only, no network). For the same (caseId, effort, repeat) the record of
 * the later run (by run timestamp) wins; superseded records are listed with their run dir.
 */
export function writeReport(runDirs: string[], scoring: ScoringFile): Summary {
  const loaded = runDirs.map((dir) => ({
    dir,
    run: JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as RunRecord,
    results: readFileSync(join(dir, 'results.jsonl'), 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l) => JSON.parse(l) as CaseResult),
  }));
  const ordered = [...loaded].sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
  const winner = new Map<string, { result: CaseResult; dir: string }>();
  const superseded: Summary['superseded'] = [];
  for (const { dir, results } of ordered) {
    for (const r of results) {
      const key = `${r.caseId}${r.effort}${r.repeat}`;
      const prev = winner.get(key);
      if (prev) {
        superseded.push({
          caseId: prev.result.caseId,
          effort: prev.result.effort,
          repeat: prev.result.repeat,
          outcome: prev.result.outcome,
          runDir: prev.dir,
        });
      }
      winner.set(key, { result: r, dir });
    }
  }
  const seen = new Set<string>();
  const merged: CaseResult[] = [];
  for (const { results } of ordered) {
    for (const r of results) {
      const key = `${r.caseId}${r.effort}${r.repeat}`;
      if (winner.get(key)?.result === r && !seen.has(key)) {
        seen.add(key);
        merged.push(r);
      }
    }
  }
  const primary = ordered[ordered.length - 1]!;
  const summary = summarise(primary.run, merged, scoring);
  summary.superseded = superseded;
  const multi = ordered.length === 1 ? undefined : ordered;
  const summaryJson =
    multi === undefined
      ? { run: primary.run, ...summary }
      : { run: primary.run, runs: multi.map((o) => ({ dir: o.dir, ...o.run })), ...summary };
  writeFileSync(join(primary.dir, 'summary.json'), `${JSON.stringify(summaryJson, null, 2)}\n`);
  writeFileSync(
    join(primary.dir, 'report.md'),
    renderMarkdown(primary.run, summary, scoring, multi),
  );
  return summary;
}
