import type {
  ArchitectureDoc,
  Bundles,
  EngineInput,
  ValidResult,
  WhatIfPatch,
} from '@systemcraft/domain';
import { type FailurePlan, type NPlusOneRow, planFailures } from '@systemcraft/scenarios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { evaluatePreview } from '@/features/results';
import { api } from '@/shared/api/client';
import { type ScenarioLoad, surgeOf } from './load';

// Failure tests and the N+1 sweep (SCN-12). The browser engine answers both; nothing here saves or changes the design.

export const TESTS: readonly { op: WhatIfPatch['op']; title: string; hint: string }[] = [
  {
    op: 'az_loss',
    title: 'Lose an availability zone',
    hint: 'Everything placed in one zone stops at once.',
  },
  {
    op: 'primary_failure',
    title: 'Lose the database primary',
    hint: 'A standby takes over if there is one; otherwise writes stop.',
  },
  {
    op: 'replicas_minus_one',
    title: 'Lose one instance',
    hint: 'The rest of the pool carries its traffic.',
  },
  {
    op: 'cold_cache',
    title: 'Empty the cache',
    hint: 'At most 20% of reads hit, so the rest go to the database.',
  },
  {
    op: 'dependency_slowdown',
    title: 'Slow a dependency',
    hint: 'A store or an external service takes five times as long to answer.',
  },
];

/** "PostgreSQL loses its primary". */
export function failureTitle(patch: WhatIfPatch, labelOf: (nodeId: string) => string): string {
  switch (patch.op) {
    case 'az_loss':
      return 'One availability zone is lost';
    case 'primary_failure':
      return `${labelOf(patch.nodeId)} loses its primary`;
    case 'replicas_minus_one':
      return `${labelOf(patch.nodeId)} loses one instance`;
    case 'cold_cache':
      return `${labelOf(patch.nodeId)} starts empty`;
    case 'dependency_slowdown':
      return `${labelOf(patch.nodeId)} answers five times slower`;
  }
}

const CHECK = { throughput: 'Throughput', latency: 'Latency', budget: 'Budget' } as const;

/** The operational checks that do not pass, each named once. The budget is a separate question. */
export const brokenChecks = (result: ValidResult): string[] => [
  ...new Set(
    result.verdict.checks
      .filter((c) => c.check !== 'budget' && c.status !== 'PASS')
      .map((c) => CHECK[c.check]),
  ),
];

/** What each fault did, in the engine's words but with the design's own names. */
export const effectsOf = (result: ValidResult, labelOf: (nodeId: string) => string): string[] =>
  result.issues
    .filter((i) => i.code === 'I_FAILURE_EFFECT')
    .map(({ nodeId, message }) =>
      nodeId ? `${labelOf(nodeId)}: ${message.slice(message.indexOf(': ') + 2)}` : message,
    );

export interface ServerCheck {
  status: 'running' | 'match' | 'differs' | 'error';
  runId?: string;
  error?: string;
}

export interface SweepRow extends NPlusOneRow {
  status: 'waiting' | 'ready' | 'error';
  result: ValidResult | null;
  inputHash: string;
  error?: string;
  server?: ServerCheck;
}

export interface Sweep {
  /** Null when the design does not validate, so nothing can be tested. */
  plan: FailurePlan | null;
  /** The same design at the same load with nothing failed. */
  intact: ValidResult | null;
  rows: SweepRow[];
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs every row one after another; another design or load starts again and drops late answers. */
export function useSweep(
  doc: ArchitectureDoc,
  load: ScenarioLoad,
  bundles: Bundles,
): Sweep & { verify: (row: SweepRow, projectId: string) => Promise<void> } {
  const surge = JSON.stringify(surgeOf(load));
  const basis = useMemo((): EngineInput => {
    const scenario = JSON.parse(surge) as ReturnType<typeof surgeOf>;
    return scenario ? { doc, scenario } : { doc };
  }, [doc, surge]);
  const fresh = useMemo((): Sweep & { basis: EngineInput } => {
    const plan = planFailures(basis, bundles);
    const waiting = { status: 'waiting', result: null, inputHash: '' } as const;
    return {
      basis,
      plan,
      intact: null,
      rows: plan?.rows.map((row) => ({ ...row, ...waiting })) ?? [],
    };
  }, [basis, bundles]);
  const [state, setState] = useState(fresh);
  const sweep = state.basis === basis ? state : fresh;

  /** Changes the sweep of this basis; an answer for an earlier one finds nothing to change. */
  const change = useCallback(
    (next: (now: Sweep) => Partial<Sweep>) =>
      setState((now) => {
        const own = now.basis === basis ? now : fresh;
        return { ...own, ...next(own) };
      }),
    [basis, fresh],
  );

  useEffect(() => {
    let live = true;
    const evaluated = async (input: EngineInput): Promise<Omit<SweepRow, keyof NPlusOneRow>> => {
      try {
        const { inputHash, result } = await evaluatePreview(input);
        return result.valid
          ? { status: 'ready', result, inputHash }
          : { status: 'error', result: null, inputHash, error: result.issues[0]?.message ?? '' };
      } catch (error) {
        return { status: 'error', result: null, inputHash: '', error: message(error) };
      }
    };
    void (async () => {
      if (fresh.rows.length === 0) return;
      const { result } = await evaluated(basis);
      if (!live) return;
      change(() => ({ intact: result }));
      for (const row of fresh.rows) {
        const outcome = await evaluated(row.input);
        if (!live) return;
        change(({ rows }) => ({
          rows: rows.map((r) => (r.nodeId === row.nodeId ? { ...r, ...outcome } : r)),
        }));
      }
    })();
    return () => {
      live = false;
    };
  }, [basis, fresh, change]);

  const verify = async (row: SweepRow, projectId: string) => {
    const { result, inputHash } = row;
    if (!result) return;
    // Late answers for another basis are dropped with it.
    const show = (server: ServerCheck) =>
      setState((now) =>
        now.basis === basis
          ? { ...now, rows: now.rows.map((r) => (r.nodeId === row.nodeId ? { ...r, server } : r)) }
          : now,
      );
    show({ status: 'running' });
    try {
      const run = await api<{ runId: string; inputHash: string; resultHash: string }>(
        'POST',
        '/api/engine/runs',
        { projectId, doc: row.input.doc, scenario: row.input.scenario },
      );
      const same = run.inputHash === inputHash && run.resultHash === result.resultHash;
      show({ status: same ? 'match' : 'differs', runId: run.runId });
    } catch (error) {
      show({ status: 'error', error: message(error) });
    }
  };

  return { plan: sweep.plan, intact: sweep.intact, rows: sweep.rows, verify };
}
