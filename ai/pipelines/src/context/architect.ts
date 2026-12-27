import type {
  ArchitectureDoc,
  Bundles,
  Fact,
  Move,
  PolicyContext,
  SpaceRequest,
  ValidResult,
} from '@systemcraft/domain';
import { eligibility } from '@systemcraft/knowledge';
import { asNamed, nameOf } from '../proposal/palette.js';
import { printDsl } from './dsl.js';

/** One idea the model had, and what the engine made of it: codes and component IDs, never a figure. */
export interface Tried {
  changes: string[];
  outcome:
    'better' | 'not_better' | 'misses_targets' | 'breaks_requirement' | 'no_price' | 'invalid';
  because: string[];
}

/** A change by its ID: what the prompt lists and the answer repeats. */
export const moveKey = ({ moveId, targetIds, params }: Move): string =>
  [moveId, ...targetIds, ...(typeof params['target'] === 'string' ? [params['target']] : [])].join(
    ':',
  );

/** Failed checks as `check at regime: component`. */
export const missesOf = (result: ValidResult): string[] =>
  result.verdict.checks.flatMap((c) =>
    c.status === 'FAIL'
      ? [
          `${c.check}${c.regime ? ` at ${c.regime}` : ''}${c.limiting ? `: ${c.limiting.nodeId}` : ''}`,
        ]
      : [],
  );

const COST_DRIVERS = 5;

/** What the `architect_moves` prompt sees, and nothing else (§2.4): the diagnosis by ID, and the changes it may pick. */
export function movesData(
  doc: ArchitectureDoc,
  result: ValidResult,
  policy: PolicyContext,
  bundles: Bundles,
  legal: readonly Move[],
  locks: SpaceRequest['locks'],
  facts: readonly Fact[],
  tried: readonly Tried[],
) {
  const report = eligibility(doc, result, policy, bundles);
  const cost = result.cost.status === 'AVAILABLE' ? Object.entries(result.cost.byNode) : [];
  return {
    design: printDsl(asNamed(doc)),
    components: doc.nodes.map((n) => ({ id: n.id, label: n.label, variant: nameOf(n) })),
    diagnosis: {
      misses: missesOf(result),
      firstLimit: result.ceilings.breaksAtNodeId ?? null,
      costDrivers: cost
        .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
        .slice(0, COST_DRIVERS)
        .map(([nodeId]) => nodeId),
      requirementGaps: report.gaps.map((g) => g.capabilityId),
    },
    mustKeep: {
      capabilities: policy.capabilities.filter((c) => c.level === 'must').map((c) => c.id),
      locked: [...policy.locks, ...(locks ?? [])].map(({ nodeId, what }) => ({ nodeId, what })),
    },
    allowed: legal.map((move) => ({
      moveId: move.moveId,
      target: move.targetIds[0] ?? '',
      ...(typeof move.params['target'] === 'string' ? { to: move.params['target'] } : {}),
      helps: bundles.catalog.moves.find((m) => m.moveId === move.moveId)?.addresses ?? [],
    })),
    facts: facts.map(({ factId, statement }) => ({ id: factId, statement })),
    tried,
  };
}
