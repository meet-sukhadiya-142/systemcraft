import type { Bundles, EngineInput, EngineResult } from '@systemcraft/domain';
import { canonicalise } from './canonical/canonicalise.js';
import { firstNonFinite, numericRangeIssue } from './canonical/numeric.js';

// CONTRACTS §8 evaluate(input, bundles): EngineResult, pure (A§8.1). The pipeline: numeric guard → validate (V1–V11,
// E1-D1-04) → canonicalise → resolve, order and propagate (E1-D1-05) → capacity and health (E1-D1-06) → latency, cost
// and verdict → assemble → resultHash. This skeleton runs the numeric guard and canonicalisation only; it stops
// rather than report a number no stage computed.
export function evaluate(input: EngineInput, bundles: Bundles): EngineResult {
  const nonFinite = firstNonFinite(input.doc);
  if (nonFinite !== null) {
    return { valid: false, issues: [numericRangeIssue(nonFinite)] };
  }
  const { inputHash } = canonicalise(input, bundles);
  throw new Error(
    `evaluate: input ${inputHash} has no stages after canonicalise yet (E1-D1-04 to E1-D1-06)`,
  );
}
