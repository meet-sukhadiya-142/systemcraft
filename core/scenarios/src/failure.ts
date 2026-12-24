import type { Bundles, EngineInput, EngineResult, WhatIfPatch } from '@systemcraft/domain';
import { failureScope, type FailureTarget, type TargetedFailure } from '@systemcraft/engine';

// Failure-test and N+1 inputs (SCN-08, A§9.4, A§9.5). Each input starts from the same untouched basis; the engine
// applies the fault, and nothing here changes the design or the bill.

/** One failure on a design at its load: the document stays as it is and an active surge moves inside the test. */
export function failureInput(basis: EngineInput, patch: WhatIfPatch): EngineInput {
  const { doc, scenario } = basis;
  const surge = scenario?.kind === 'surge' && scenario.multiplier !== 1 ? scenario : undefined;
  return { doc, scenario: { kind: 'whatif', patch, ...(surge ? { surge } : {}) } };
}

export interface NPlusOneRow {
  nodeId: string;
  op: Extract<TargetedFailure, 'replicas_minus_one' | 'primary_failure'>;
  input: EngineInput;
}

export interface FailurePlan {
  /** What each failure test can run on. */
  targets: FailureTarget[];
  /** One independent loss per eligible component, in node order. */
  rows: NPlusOneRow[];
  /** Components with traffic that N+1 does not cover, and why. Never counted as passes. */
  unsupported: { nodeId: string; reason: string }[];
}

const COVERED = new Set(['compute', 'cache', 'store', 'buffer', 'batch']);

/** The failure tests and the N+1 sweep of one basis, or null when its design does not validate. */
export function planFailures(basis: EngineInput, bundles: Bundles): FailurePlan | null {
  const scope = failureScope(basis, bundles);
  if (!scope) return null;
  const rows = scope.targets
    .flatMap(({ op, nodeId, unavailable }): NPlusOneRow[] =>
      unavailable === null && (op === 'replicas_minus_one' || op === 'primary_failure')
        ? [{ nodeId, op, input: failureInput(basis, { op, nodeId }) }]
        : [],
    )
    .sort((a, b) => (a.nodeId < b.nodeId ? -1 : 1));
  const tested = new Set(rows.map((row) => row.nodeId));
  const nodes = new Map(basis.doc.nodes.map((n) => [n.id, n]));
  const unsupported = scope.loaded.flatMap((nodeId) => {
    const node = nodes.get(nodeId);
    const variant = bundles.catalog.variants.find((v) => v.id === node?.variant);
    if (!node || !variant || !COVERED.has(variant.role) || tested.has(nodeId)) return [];
    const reason = node.policies?.autoscaling
      ? 'It scales automatically, and its maximum is not a spare instance'
      : variant.elasticity === 'per-request'
        ? 'The provider runs it, so there is no instance of yours to lose'
        : 'Its nodes hold data, so none is a spare instance';
    return [{ nodeId, reason }];
  });
  return { targets: scope.targets, rows, unsupported };
}

/** Whether a design keeps working after a loss: every operational check passes in every regime, budget aside. */
export const survives = (result: EngineResult): boolean =>
  result.valid && result.verdict.checks.every((c) => c.check === 'budget' || c.status === 'PASS');
