import type {
  Bundles,
  EngineInput,
  PolicyContext,
  SearchSpace,
  SearchSummary,
} from '@systemcraft/domain';
import { enumerate, startRecord } from '../enumerate/enumerate.js';

/** More than any design costs, and still a whole number of micro-USD. */
const NO_LIMIT_USD = 1_000_000_000;

/**
 * The cheapest design of an infeasible space that meets every target but the budget: the least the budget has to be
 * (A§10.8). The same search with the budget lifted, so it is as exhaustive as the proof; null when nothing meets the
 * other targets or the allowance ends before that is settled.
 */
export function cheapestWithoutBudget(
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
): SearchSummary['withoutBudget'] | null {
  const { doc } = input;
  const lifted: EngineInput = {
    ...input,
    doc: { ...doc, constraints: { ...doc.constraints, monthlyBudgetUsd: NO_LIMIT_USD } },
  };
  const record = startRecord(lifted, space, bundles, policy);
  const search = enumerate(lifted, space, bundles, policy, record);
  let next = search.next();
  while (!next.done) next = search.next();
  const { status, winner } = next.value;
  return status === 'OPTIMAL' && winner
    ? { position: winner.position, costMicroUsd: winner.costMicroUsd }
    : null;
}
