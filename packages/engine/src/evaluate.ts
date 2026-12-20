import type { Bundles, EngineInput, EngineResult } from '@systemcraft/domain';
import { firstNonFinite, numericRangeIssue } from './canonical/numeric.js';
import { validate } from './validate/validate.js';

// CONTRACTS §8 evaluate(input, bundles): EngineResult, pure (A§8.1). The pipeline: numeric guard → validate (V1–V11)
// → canonicalise → resolve, order and propagate → capacity and health (E1-D1-06) → latency, cost and verdict →
// assemble → resultHash. An invalid graph returns its issues and is never evaluated; a valid one stops here until the
// capacity stage lands, rather than report a number no stage computed.
export function evaluate(input: EngineInput, bundles: Bundles): EngineResult {
  const nonFinite = firstNonFinite(input.doc);
  if (nonFinite !== null) {
    return { valid: false, issues: [numericRangeIssue(nonFinite)] };
  }
  const issues = validate(input.doc, bundles);
  if (issues.some((item) => item.severity === 'error')) {
    return { valid: false, issues };
  }
  throw new Error(
    'evaluate: the capacity, latency, cost and verdict stages land with E1-D1-06 and later',
  );
}
