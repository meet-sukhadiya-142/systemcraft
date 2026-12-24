import type {
  Bundles,
  ComputedOption,
  PolicyContext,
  ScenarioBasis,
  ScenarioComputation,
  ScenarioSpec,
  SizingChoice,
} from '@systemcraft/domain';
import { currentSizing } from '@systemcraft/optimizer';
import { compareOptions, deltasBetween } from './comparison.js';
import { overloaded, writesAlone } from './facts.js';
import { evaluateOption, overBudget, validResult } from './option.js';
import { nodeSizer, type Sized } from './sizes.js';

// Vertical, horizontal and hybrid scaling of one node, every other node fixed, at the basis load (A§9.2).

function sizeText({ tier, replicas, shards }: SizingChoice, isStore: boolean): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const parts = [tier];
  if (shards !== undefined) parts.push(count(shards, 'shard'));
  if (replicas !== undefined && isStore)
    parts.push(replicas > 0 ? `+ ${count(replicas, 'read replica')}` : undefined);
  else if (replicas !== undefined) parts.push(`×${replicas}`);
  return parts.filter(Boolean).join(' ');
}

function notesFor(
  option: ComputedOption,
  nodeId: string,
  clears: boolean,
  bundles: Bundles,
): string[] {
  const result = validResult(option);
  if (!result || !option.input) return [];
  const mode = option.input.doc.constraints.feasibilityMode;
  const { nodes } = option.input.doc;
  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.label ?? id;
  const node = nodes.find((n) => n.id === nodeId);
  const notes: string[] = [];
  const writes = writesAlone(result, nodeId);
  if (option.kind === 'horizontal' && writes !== null && overloaded(writes, mode))
    notes.push(`cannot fix: writes are bound to the primary (${writes.toFixed(2)})`);
  else if (!clears) notes.push(`${labelOf(nodeId)} is still overloaded`);
  if (node?.policies?.autoscaling && option.kind !== 'baseline')
    notes.push('The count is the autoscaling maximum');
  const tier = node && currentSizing(node, bundles).tier;
  const share = bundles.catalog.tiers.find(
    (t) => t.id === tier && t.variant === node?.variant,
  )?.baselineShare;
  if (share !== undefined && share < 1)
    notes.push(`${tier} is burstable, so only its baseline CPU counts`);
  const { breaksAtNodeId, breaksAtDimension } = result.ceilings;
  if (breaksAtNodeId !== undefined)
    notes.push(
      `Next limit: ${labelOf(breaksAtNodeId)}${breaksAtDimension ? ` (${breaksAtDimension})` : ''}`,
    );
  if (overBudget(result)) notes.push('budget still exceeded');
  return notes;
}

/** Null when the node has no size or count that could change, or a lock fixes it. */
export function scaling(
  basis: ScenarioBasis,
  nodeId: string,
  bundles: Bundles,
  policy: PolicyContext,
): ScenarioComputation | null {
  const sizer = nodeSizer(basis.input, nodeId, policy, bundles);
  const sized = sizer && {
    vertical: sizer.vertical(),
    horizontal: sizer.horizontal(),
    hybrid: sizer.hybrid(),
  };
  if (!sized || Object.values(sized).every((s) => s === null)) return null;

  const isStore = basis.input.doc.nodes.some((n) => n.id === nodeId && n.type === 'rdbms');
  const spec: ScenarioSpec = { kind: 'scaling', nodeId };
  const baseline = evaluateOption(
    { optionKey: 'baseline', kind: 'baseline', label: 'As built', input: basis.input, patch: null },
    bundles,
  );
  baseline.notes = notesFor(baseline, nodeId, true, bundles);
  const option = (kind: keyof typeof sized, title: string, found: Sized | null) => {
    if (!found) return [];
    const next = evaluateOption(
      {
        optionKey: kind,
        kind,
        label: `${title}: ${sizeText(found.choice, isStore)}`,
        input: { ...basis.input, doc: found.doc },
        patch: { moves: [], sizing: [found.choice] },
        spec,
      },
      bundles,
    );
    next.notes = notesFor(next, nodeId, found.clears, bundles);
    return [next];
  };
  const options = [
    baseline,
    ...option('vertical', 'Vertical', sized.vertical),
    ...option('horizontal', 'Horizontal', sized.horizontal),
    ...option('hybrid', 'Hybrid', sized.hybrid),
  ];
  return {
    kind: 'scaling',
    basisHash: baseline.inputHash ?? '',
    ...compareOptions({
      basis,
      options,
      deltas: options.slice(1).flatMap((o) => deltasBetween(baseline, o, nodeId)),
      policy,
      bundles,
    }),
  };
}
