import type { SearchSummary, ValidResult } from '@systemcraft/domain';

export interface CheaperDesign {
  /** What the search established: only OPTIMAL makes the alternative the lowest cost in the space. */
  status: SearchSummary['status'];
  alternative: { inputHash: string; costMicroUsd: number } | null;
  /** Monthly saving against the reviewed design; null without an alternative or a priced baseline. */
  gapMicroUsd: number | null;
}

/** G10 (A§10.8): a verified cheaper design found by the same search without the model, and by how much. */
export function cheaperDesign(baseline: ValidResult, summary: SearchSummary): CheaperDesign {
  const { status, winner } = summary;
  const now = baseline.cost.status === 'AVAILABLE' ? baseline.cost.totalMicroUsd : null;
  // A design that misses its targets has no price to beat: any verified design is an improvement.
  const better =
    winner !== undefined &&
    winner.inputHash !== baseline.inputHash &&
    (baseline.verdict.overall !== 'FEASIBLE' || now === null || winner.costMicroUsd < now);
  if (!better) return { status, alternative: null, gapMicroUsd: null };
  return {
    status,
    alternative: winner,
    gapMicroUsd: now === null ? null : now - winner.costMicroUsd,
  };
}
