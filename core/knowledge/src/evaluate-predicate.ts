import type {
  ArchitectureDoc,
  Bundles,
  PolicyContext,
  PredicateOutcome,
  ValidResult,
} from '@systemcraft/domain';
import { designGraph } from './graph.js';
import { PREDICATES } from './predicates/index.js';
import { Evidence, fail } from './predicates/outcome.js';

/**
 * CONTRACTS §3.6: evaluates one capability or rule predicate against a design, its pinned result and the pinned
 * policy. Pure. An unknown predicate fails rather than passing silently.
 */
export function evaluatePredicate(
  predicateId: string,
  doc: ArchitectureDoc,
  result: ValidResult | null,
  policy: PolicyContext,
  bundles: Bundles,
): PredicateOutcome {
  const predicate = Object.hasOwn(PREDICATES, predicateId) ? PREDICATES[predicateId] : undefined;
  if (!predicate) return fail(predicateId, new Evidence(), `unknown predicate "${predicateId}"`);
  return predicate({ doc, result, policy, bundles, g: designGraph(doc, bundles) });
}
