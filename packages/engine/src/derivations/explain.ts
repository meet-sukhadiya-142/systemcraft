import type { Derivation, ValidResult } from '@systemcraft/domain';

// CONTRACTS §8 explain(result, pointer). Until the derivation registry lands (E1-D3-03) this returns only a derivation
// the engine stored in `result.derivations`; it never synthesises one. Callers check the pointer first (the server
// answers 404 E_NOT_FOUND and the worker null), so an unknown pointer here is a programming error.
export function explain(result: ValidResult, pointer: string): Derivation {
  const derivation = result.derivations[pointer];
  if (derivation === undefined) {
    throw new RangeError(`No stored derivation for ${pointer}`);
  }
  return derivation;
}
