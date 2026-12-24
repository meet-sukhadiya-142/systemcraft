import type { ArchitectureDoc, Bundles, Health, ValidResult } from '@systemcraft/domain';
import { variantOf } from '@systemcraft/optimizer';

// Facts read from a stored engine result. Nothing here recalculates a load, a capacity or a price.

type Mode = 'no_critical' | 'healthy_only';

export const thresholdOf = (mode: Mode): number => (mode === 'healthy_only' ? 0.7 : 0.95);

/** Healthy-only is a strict bound, no-critical an inclusive one (A§8.10). */
export const overloaded = (rho: number, mode: Mode): boolean =>
  mode === 'healthy_only' ? rho >= 0.7 : rho > 0.95;

const HEALTH_RANK: Record<Health, number> = {
  idle: 0,
  elastic: 0,
  healthy: 0,
  warning: 1,
  critical: 2,
};
export const worse = (now: Health, before: Health): boolean =>
  HEALTH_RANK[now] > HEALTH_RANK[before];

export const finite = (value: number | string): number =>
  typeof value === 'number' ? value : Number.POSITIVE_INFINITY;

/** The slowest regime's end-to-end latency and where it is stored. */
export function slowest(result: ValidResult): { value: number | 'unstable'; pointer: string } {
  let worst: { value: number | 'unstable'; pointer: string } = {
    value: 0,
    pointer: '/regimes/baseline/latency/e2eMs',
  };
  for (const [regime, { latency }] of Object.entries(result.regimes).sort(([a], [b]) =>
    a < b ? -1 : 1,
  ))
    if (finite(latency.e2eMs) > finite(worst.value))
      worst = { value: latency.e2eMs, pointer: `/regimes/${regime}/latency/e2eMs` };
  return worst;
}

/** The highest share of a relational primary that writes alone take, over all regimes (A§9.2). */
export function writesAlone(result: ValidResult, nodeId: string): number | null {
  let worst: number | null = null;
  for (const regime of Object.keys(result.regimes)) {
    const inputs = result.derivations[`/regimes/${regime}/nodes/${nodeId}/utilisation/cpu`]?.inputs;
    const writes = inputs?.['writeRps'];
    const capacity = inputs?.['muWrite'];
    if (typeof writes !== 'number' || typeof capacity !== 'number' || capacity <= 0) continue;
    worst = Math.max(worst ?? 0, writes / capacity);
  }
  return worst;
}

/** "db writes alone exceed primary capacity (1.20)", for each relational primary where that is so. */
export function writeBoundNotes(
  doc: ArchitectureDoc,
  result: ValidResult,
  bundles: Bundles,
): string[] {
  const mode = result.inputs.constraints.feasibilityMode;
  return doc.nodes.flatMap((node) => {
    if (variantOf(node, bundles)?.archetype !== 'store.primaryReplica') return [];
    const ratio = writesAlone(result, node.id);
    return ratio !== null && overloaded(ratio, mode)
      ? [`${node.id} writes alone exceed primary capacity (${ratio.toFixed(2)})`]
      : [];
  });
}
