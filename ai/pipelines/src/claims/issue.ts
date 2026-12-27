import type { Delta, IssuedClaim, ValidResult } from '@systemcraft/domain';
import { fromPointer, toPointer } from '@systemcraft/domain';

// A§2.6 step 1: the statements a model may select, built by code from pinned runs and stored deltas before the call.
// A claim says what it is about and where its value lives; the value itself is read only by the renderer.

export interface ClaimRun {
  runId: string;
  result: ValidResult;
  /** The comparison option the run belongs to. */
  optionId?: string;
}

/** The scalar at a pointer of a stored run, or undefined when it is missing or not a scalar. */
export function readScalar(result: ValidResult, pointer: string): number | string | undefined {
  let value: unknown = result;
  for (const key of fromPointer(pointer)) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = Reflect.get(value, key);
  }
  return typeof value === 'number' || typeof value === 'string' ? value : undefined;
}

type Draft = Omit<IssuedClaim, 'claimId'>;
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function runClaims({ runId, result, optionId }: ClaimRun): Draft[] {
  const drafts: Draft[] = [];
  const add = (
    subject: string,
    metric: string,
    unit: string,
    path: readonly (string | number)[] | string,
    extra: Pick<Draft, 'regime' | 'comparator'> = {},
  ) => {
    const pointer = typeof path === 'string' ? path : toPointer(path);
    if (readScalar(result, pointer) === undefined) return;
    drafts.push({
      subject,
      metric,
      ...(optionId === undefined ? {} : { optionId }),
      unit,
      ...extra,
      operand: { kind: 'run', runId, pointer },
    });
  };

  // Each check's own figure, with the comparison the engine made.
  result.verdict.checks.forEach((check, index) => {
    if (check.status === 'UNAVAILABLE') return;
    add('design', check.check, check.unit, ['verdict', 'checks', index, 'actual'], {
      ...(check.regime === undefined ? {} : { regime: check.regime }),
      comparator: check.status === 'PASS' ? 'meets' : 'violates',
    });
  });
  add('design', 'monthlyCost', 'microUSD', '/cost/totalMicroUsd');
  add('design', 'systemMaxRps', 'rps', '/ceilings/systemMaxRps');
  for (const regime of ['baseline', 'peak'] as const) {
    const at = result.regimes[regime];
    if (!at) continue;
    add('design', 'e2eMs', 'ms', ['regimes', regime, 'latency', 'e2eMs'], { regime });
    for (const nodeId of Object.keys(at.nodes).sort(byText)) {
      if (at.nodes[nodeId]?.rho === 'not_applicable') continue;
      add(nodeId, 'utilisation', 'ratio', ['regimes', regime, 'nodes', nodeId, 'rho'], { regime });
    }
  }
  if (result.cost.status === 'AVAILABLE') {
    for (const nodeId of Object.keys(result.cost.byNode).sort(byText)) {
      add(nodeId, 'monthlyCost', 'microUSD', ['cost', 'byNode', nodeId]);
    }
  }
  // What waits in a queue or stream, and for how long: the workers behind it never show it.
  const busiest = result.regimes.peak ? 'peak' : 'baseline';
  const queues = result.regimes[busiest]?.queues ?? {};
  for (const nodeId of Object.keys(queues).sort(byText)) {
    if (!((queues[nodeId]?.peakBacklog ?? 0) > 0)) continue;
    const at = ['regimes', busiest] as const;
    const regime = { regime: busiest } as const;
    add(nodeId, 'backlog', 'messages', [...at, 'queues', nodeId, 'peakBacklog'], regime);
    add(nodeId, 'longestWait', 's', [...at, 'latency', 'asyncCompletionSec', nodeId], regime);
  }
  return drafts;
}

/** A stored delta with both operands; one with no value or a missing operand supports no claim. */
function deltaClaim(scenarioSetId: string, delta: Delta, runs: readonly ClaimRun[]): Draft[] {
  const [from, to, ...rest] = delta.operands;
  if (delta.value === null || !from || !to || rest.length > 0) return [];
  const scalar = ({ runId, pointer }: typeof from) => {
    const run = runs.find((r) => r.runId === runId);
    return run && readScalar(run.result, pointer);
  };
  const [x, y] = [scalar(from), scalar(to)];
  if (typeof x !== 'number' || typeof y !== 'number') return [];
  return [
    {
      subject: `${delta.toOptionId} compared with ${delta.fromOptionId}`,
      metric: delta.metric,
      optionId: delta.toOptionId,
      unit: delta.unit,
      comparator: y > x ? 'higher' : y < x ? 'lower' : 'equal',
      operand: { kind: 'delta', scenarioSetId, deltaId: delta.deltaId, from, to },
      formula: delta.formula,
    },
  ];
}

/** Every claim of the pinned runs, then of the stored deltas. IDs are opaque and stable for the same input. */
export function issueClaims(
  runs: readonly ClaimRun[],
  comparison?: { scenarioSetId: string; deltas: readonly Delta[] },
): IssuedClaim[] {
  const drafts = [
    ...runs.flatMap(runClaims),
    ...(comparison?.deltas ?? []).flatMap((d) =>
      deltaClaim(comparison?.scenarioSetId ?? '', d, runs),
    ),
  ];
  return drafts.map((draft, index) => ({ claimId: `c${index + 1}`, ...draft }));
}
