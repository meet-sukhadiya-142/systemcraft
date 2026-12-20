import { describe, expect, it } from 'vitest';
import { ValidResult } from '@systemcraft/domain';
import fixture from '@systemcraft/domain/fixtures/engine-result.i1.json' with { type: 'json' };
import { explain } from '../src/index.js';

// CONTRACTS §8: explain(result, pointer) is defined for pointers in result.derivations, and callers check first. Until
// the derivation registry lands (E1-D3-03) it returns only what the result stored.

describe('explain (stub until E1-D3-03)', () => {
  const stored = ValidResult.parse(fixture);

  it('returns the derivation the result stored for a pointer', () => {
    expect(explain(stored, '/regimes/baseline/nodes/db/rho')).toEqual(
      stored.derivations['/regimes/baseline/nodes/db/rho'],
    );
  });

  it('never synthesises a derivation for a pointer the result did not store', () => {
    expect(() => explain(stored, '/regimes/baseline/nodes/app/rho')).toThrow(RangeError);
    expect(() => explain({ ...stored, derivations: {} }, '/regimes/baseline/nodes/db/rho')).toThrow(
      RangeError,
    );
  });
});
