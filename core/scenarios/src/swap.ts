import {
  type ArchitectureDoc,
  type BlockedOption,
  type Bundles,
  type ComputedOption,
  isMoveError,
  type Move,
  type PolicyContext,
  type ScenarioBasis,
  type ScenarioComputation,
  type ScenarioSpec,
  type SearchLock,
  type SizingResult,
  standInOf,
  type SwapTarget,
} from '@systemcraft/domain';
import { swapGuard } from '@systemcraft/knowledge';
import { applyMove, sizeAll, sizingDiff } from '@systemcraft/optimizer';
import { compareOptions, deltasBetween } from './comparison.js';
import { overloaded } from './facts.js';
import { evaluateOption, overBudget, validResult } from './option.js';
import { peakRho } from './sizes.js';

// Component swaps (A§9.3): check first, rewrite once, then compare as built and resized at the same load.

const QUEUE = 'queue.sqs';

/** The node a swap is judged on and the variant it leads to. */
function siteOf(doc: ArchitectureDoc, target: SwapTarget): { nodeId: string; to: string } | null {
  if ('nodeId' in target) return { nodeId: target.nodeId, to: target.target };
  const edge = doc.edges.find((e) => e.id === target.edgeId);
  return edge ? { nodeId: edge.source, to: QUEUE } : null;
}

const MENU: readonly (readonly [string, string])[] = [
  ['rdbms', 'nosql.dynamodb'],
  ['compute', 'serverless.lambda'],
  ['apiGateway', 'loadBalancer.alb'],
  ['compute', QUEUE],
];

/** Why this swap is not offered at all, or null. A swap that is offered but not allowed is a blocked option. */
export function swapProblem(doc: ArchitectureDoc, target: SwapTarget): string | null {
  const site = siteOf(doc, target);
  const node = site && doc.nodes.find((n) => n.id === site.nodeId);
  if (!node) return 'The target is not in the design';
  const standIn = 'nodeId' in target ? standInOf(node) : null;
  if (standIn) return `${node.label} stands for: ${standIn.label}`;
  const to = 'nodeId' in target ? target.target : QUEUE;
  return MENU.some(([from, into]) => from === node.type && into === to)
    ? null
    : `${node.variant} cannot be swapped for ${to}`;
}

const attemptedOf = (target: SwapTarget): ScenarioSpec =>
  'nodeId' in target
    ? { kind: 'swap', nodeId: target.nodeId, target: target.target }
    : { kind: 'swap', edgeId: target.edgeId, target: target.target };

/** The rewrite for a target. Also used by the COST-04 price comparison. */
export function swapMove(target: SwapTarget, policy: PolicyContext): Move {
  if ('edgeId' in target)
    return { moveId: 'make_async_via_queue', targetIds: [target.edgeId], params: {} };
  if (target.target === 'loadBalancer.alb')
    return { moveId: 'apigw_to_alb', targetIds: [target.nodeId], params: {} };
  const strong = target.target === 'nosql.dynamodb' && policy.traits.includes('strong_consistency');
  return {
    moveId: 'swap',
    targetIds: [target.nodeId],
    params: { target: target.target, ...(strong ? { readConsistency: 'strong' } : {}) },
  };
}

const NOTES: Readonly<Record<string, readonly string[]>> = {
  'nosql.dynamodb': [
    'The design does not record whether multi-row transactions are needed. Confirm that before moving',
  ],
  'serverless.lambda': ['Time spent waiting on other components is not in the mapped duration'],
  queueWorker: [
    'The caller gets an acknowledgement, not the finished write',
    'The worker must be idempotent: a message can arrive more than once',
  ],
};

/** Sizes the nodes the swap created, changed or overloaded, and nothing else unless latency still fails. */
function sizeSwapped(
  basis: ScenarioBasis,
  swapped: ComputedOption & { input: NonNullable<ComputedOption['input']> },
  policy: PolicyContext,
  bundles: Bundles,
): SizingResult {
  const { doc } = swapped.input;
  const mode = doc.constraints.feasibilityMode;
  const before = new Map(basis.input.doc.nodes.map((n) => [n.id, n]));
  const result = validResult(swapped);
  const untouched: SearchLock[] = doc.nodes
    .filter((n) => before.get(n.id) === n && !(result && overloaded(peakRho(result, n.id), mode)))
    .flatMap((n) => [
      { nodeId: n.id, what: 'tier' as const },
      { nodeId: n.id, what: 'count' as const },
    ]);
  const size = (locks: SearchLock[]) =>
    sizeAll(
      swapped.input,
      { regimes: [], feasibilityMode: mode, enforceBudget: false, locks },
      bundles,
      policy,
    );
  const first = size([...policy.locks, ...untouched]);
  return first.failed.some((c) => c.check !== 'budget') ? size(policy.locks) : first;
}

export function swap(
  basis: ScenarioBasis,
  target: SwapTarget,
  bundles: Bundles,
  policy: PolicyContext,
): ScenarioComputation {
  const { doc } = basis.input;
  const attempted = attemptedOf(target);
  const baseline = evaluateOption(
    { optionKey: 'baseline', kind: 'baseline', label: 'As built', input: basis.input, patch: null },
    bundles,
  );
  const finish = (rest: ComputedOption[]): ScenarioComputation => {
    const options = [baseline, ...rest];
    return {
      kind: 'swap',
      basisHash: baseline.inputHash ?? '',
      ...compareOptions({
        basis,
        options,
        deltas: rest.flatMap((o) => deltasBetween(baseline, o)),
        policy,
        bundles,
      }),
    };
  };
  const site = siteOf(doc, target);
  const label =
    'edgeId' in target
      ? 'Queue-backed writes'
      : `${doc.nodes.find((n) => n.id === target.nodeId)?.label ?? target.nodeId} → ${bundles.catalog.variants.find((v) => v.id === target.target)?.label ?? target.target}`;
  const block = (blocker: Pick<BlockedOption, 'ruleId' | 'message' | 'factIds'>) =>
    finish([
      {
        optionKey: 'swapped',
        kind: 'swapped',
        label,
        spec: attempted,
        patch: null,
        input: null,
        inputHash: null,
        result: null,
        blocked: { ...blocker, attempted, requirementRev: basis.requirementRev },
        notes: [],
      },
    ]);

  const guard = site && swapGuard(doc, site.nodeId, site.to, policy, bundles);
  if (!guard)
    return block({ ruleId: 'swap_matrix', message: 'This swap is not supported', factIds: [] });
  if (guard.blocker) return block(guard.blocker);
  const move = swapMove(target, policy);
  const next = applyMove(doc, move);
  if (isMoveError(next))
    return block({ ruleId: next.ruleId ?? next.moveId, message: next.message, factIds: [] });

  const swapped = evaluateOption(
    {
      optionKey: 'swapped',
      kind: 'swapped',
      label,
      input: { ...basis.input, doc: next },
      patch: { moves: [move], sizing: [] },
      spec: attempted,
      notes: [...(NOTES[target.target] ?? [])],
    },
    bundles,
  );
  const { input, result } = swapped;
  if (!input || !result?.valid) {
    const issue = result && !result.valid ? result.issues[0]?.message : undefined;
    return block({
      ruleId: move.moveId,
      message: `The changed design is not valid${issue ? `: ${issue}` : ''}`,
      factIds: [],
    });
  }

  const sizing = sizeSwapped(basis, { ...swapped, input }, policy, bundles);
  const sizes = sizingDiff(next, sizing.asBuilt.input.doc, bundles);
  const sized = evaluateOption(
    {
      optionKey: 'swapped_sized',
      kind: 'swapped_sized',
      label: `${label}, ${sizes.length > 0 ? 'resized' : 'no resizing needed'}`,
      input: sizing.asBuilt.input,
      patch: { moves: [move], sizing: sizes },
      spec: attempted,
      sizing,
    },
    bundles,
  );
  const created = new Set(next.nodes.filter((n) => !doc.nodes.includes(n)).map((n) => n.id));
  const others = sizes.filter((s) => !created.has(s.nodeId)).map((s) => s.nodeId);
  sized.notes = [
    ...swapped.notes,
    ...(others.length > 0 ? [`Also resized: ${others.join(', ')}`] : []),
    ...(sizing.failed.some((c) => c.check !== 'budget')
      ? ['No size meets every throughput and latency target']
      : []),
    ...(overBudget(validResult(sized)) ? ['budget still exceeded'] : []),
  ];
  return finish([swapped, sized]);
}
