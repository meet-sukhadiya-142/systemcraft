import type {
  ArchitectureDoc,
  Bundles,
  EngineInput,
  PolicyContext,
  SizingChoice,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { eligibility } from '@systemcraft/knowledge';
import {
  applySizing,
  backlogRho,
  choiceAt,
  currentSizing,
  type NodeChoices,
  sizingChoices,
} from '@systemcraft/optimizer';
import { finite, overloaded } from './facts.js';
import { totalOf } from './option.js';

// Sizes for one node with every other node fixed (A§9.2). Each candidate is a full engine run at the basis load.

export interface Sized {
  doc: ArchitectureDoc;
  choice: SizingChoice;
  result: ValidResult;
  /** The node is under the feasibility threshold in every regime. */
  clears: boolean;
}

export interface NodeSizer {
  /** The smallest larger tier that clears the threshold, else the largest one. */
  vertical(): Sized | null;
  /** The fewest extra instances that clear it, else the fewest that reach the lowest possible load. */
  horizontal(): Sized | null;
  /** The cheapest tier × count that clears it, preferring one that meets the policy and the latency target. */
  hybrid(): Sized | null;
}

export function peakRho(result: ValidResult, nodeId: string): number {
  let worst = 0;
  for (const { nodes } of Object.values(result.regimes)) {
    const rho = nodes[nodeId]?.rho;
    if (rho !== undefined && rho !== 'not_applicable') worst = Math.max(worst, finite(rho));
  }
  return worst;
}

/** VM sizes with a `g` generation suffix run arm64. A larger size never changes the processor family. */
const family = (tier: string | undefined): string =>
  tier !== undefined && /^vm\.[a-z]+\d+g\./.test(tier) ? 'arm64' : 'default';

function inOrder(a: readonly number[], b: readonly number[]): number {
  const at = a.findIndex((value, i) => value !== b[i]);
  return at < 0 ? 0 : (a[at] ?? 0) < (b[at] ?? 0) ? -1 : 1;
}

export function nodeSizer(
  input: EngineInput,
  nodeId: string,
  policy: PolicyContext,
  bundles: Bundles,
): NodeSizer | null {
  const { doc } = input;
  const node = doc.nodes.find((n) => n.id === nodeId);
  const all = sizingChoices(doc, bundles, policy.locks).find((n) => n.nodeId === nodeId);
  if (!node || !all) return null;
  const now = currentSizing(node, bundles);
  const mode = doc.constraints.feasibilityMode;

  /** Usable CPU, memory, then catalog order, which lists sizes without either from small to large. */
  const size = (tier: string | undefined): number[] => {
    const at = bundles.catalog.tiers.findIndex((t) => t.variant === node.variant && t.id === tier);
    const spec = bundles.catalog.tiers[at];
    const power = [(spec?.vcpu ?? 0) * (spec?.baselineShare ?? 1), spec?.memoryGB ?? 0];
    return power.some((p) => p > 0) ? power : [0, 0, at];
  };
  const choices: NodeChoices = {
    ...all,
    ladders: all.ladders
      .filter((l) => family(l.tier) === family(now.tier))
      .sort((a, b) => inOrder(size(a.tier), size(b.tier))),
  };

  /** The load of the component and of what waits for it. */
  const loadOf = (sized: ArchitectureDoc, result: ValidResult): number =>
    Math.max(peakRho(result, nodeId), backlogRho(sized, result, nodeId));

  const at = (choice: SizingChoice): Sized | null => {
    const next = applySizing(doc, [choice], bundles);
    const result = evaluate({ ...input, doc: next }, bundles);
    return result.valid
      ? { doc: next, choice, result, clears: !overloaded(loadOf(next, result), mode) }
      : null;
  };

  /** Load never rises with the count, so a binary search finds the fewest that do the job. */
  const fewest = (ladder: number, from: number): Sized | null => {
    const counts = choices.ladders[ladder]?.counts ?? [];
    let low = counts.findIndex((c) => c >= from);
    let high = counts.length - 1;
    let best = low < 0 ? null : at(choiceAt(choices, ladder, high));
    if (!best) return null;
    const { clears } = best;
    const floor = loadOf(best.doc, best.result);
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const sized = at(choiceAt(choices, ladder, middle));
      if (sized && (clears ? sized.clears : loadOf(sized.doc, sized.result) <= floor)) {
        best = sized;
        high = middle;
      } else low = middle + 1;
    }
    return best;
  };

  return {
    vertical() {
      let last: Sized | null = null;
      for (const { tier } of choices.ladders) {
        if (tier === undefined || inOrder(size(tier), size(now.tier)) <= 0) continue;
        last = at({ nodeId, ...now, tier }) ?? last;
        if (last?.clears) break;
      }
      return last;
    },
    horizontal() {
      if (choices.field === null) return null;
      const ladder = choices.ladders.findIndex((l) => l.tier === now.tier);
      return ladder < 0 ? null : fewest(ladder, (now[choices.field] ?? 0) + 1);
    },
    hybrid() {
      const free = choices.ladders.length > 1 && (choices.ladders[0]?.counts.length ?? 0) > 1;
      if (choices.field === null || !free) return null;
      const ranked = choices.ladders.flatMap((_, i) => {
        const sized = fewest(i, 0);
        if (!sized) return [];
        const slow = sized.result.verdict.checks.some(
          (c) => c.check === 'latency' && c.status === 'FAIL',
        );
        const { eligible } = eligibility(sized.doc, sized.result, policy, bundles);
        const cost = totalOf(sized.result) ?? Number.POSITIVE_INFINITY;
        const rho = sized.clears ? 0 : loadOf(sized.doc, sized.result);
        return [
          { sized, key: [Number(!sized.clears), rho, Number(!eligible), Number(slow), cost] },
        ];
      });
      return ranked.sort((a, b) => inOrder(a.key, b.key))[0]?.sized ?? null;
    },
  };
}
