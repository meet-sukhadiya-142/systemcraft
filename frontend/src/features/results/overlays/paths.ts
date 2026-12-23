import type { PathWitness, Regime, ValidResult } from '@systemcraft/domain';

// RES-FR-11: overlays come straight from the engine's path witnesses. React never traces a path.

export interface PathOverlay {
  witness: PathWitness;
  nodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
}

const overlayOf = (witness: PathWitness | undefined): PathOverlay | null =>
  witness
    ? { witness, nodeIds: new Set(witness.nodeIds), edgeIds: new Set(witness.edgeIds) }
    : null;

/** The regime's results, or the baseline when the result has no such regime. */
export const regimeOf = (result: ValidResult, regime: Regime) =>
  result.regimes[regime] ?? result.regimes.baseline;

/** The critical path (`latency.criticalPathId`) and the miss path (`read:miss`, only while active). */
export function pathOverlays(
  result: ValidResult | null,
  regime: Regime,
): { critical: PathOverlay | null; miss: PathOverlay | null } {
  if (!result) return { critical: null, miss: null };
  const { paths, criticalPathId } = regimeOf(result, regime).latency;
  return {
    critical: overlayOf(
      criticalPathId === null ? undefined : paths.find((p) => p.pathId === criticalPathId),
    ),
    miss: overlayOf(paths.find((p) => p.pathId === 'read:miss' && p.active)),
  };
}
