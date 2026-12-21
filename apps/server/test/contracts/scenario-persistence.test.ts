import { describe, expect, it } from 'vitest';
import {
  ScenarioSet,
  basisIdFromCanonicalJson,
  canonicalJson,
  sha256Hex,
} from '@systemcraft/domain';
import stored from '@systemcraft/domain/fixtures/scenario-set.surge.i1.json' with { type: 'json' };

// CONTRACTS §10 check 10 at fixture level (DAILY-PLAN §1.1, real from D4): E3's stored surge ScenarioSet for I1
// reloads byte-identical, and its basis is the content-addressed key every option forks from (CONTRACTS §3.4). The
// options it lacks (blocked, unpriced, resized) and the basis walk arrive with the D4 scenario work.

describe('Check 10 · scenario persistence (fixture-level until D4)', () => {
  it('reloads the stored ScenarioSet byte-identical through canonical JSON', () => {
    const first = canonicalJson(ScenarioSet.parse(stored));
    const reloaded = canonicalJson(ScenarioSet.parse(JSON.parse(first)));

    expect(reloaded).toBe(first);
    expect(first).toBe(canonicalJson(stored));
  });

  it('stores a basis whose ID, document hash and workload hash are its own content addresses', () => {
    const { basis, comparison } = ScenarioSet.parse(stored);
    const { versionId, docHash, requirementRev, surge, versions } = basis;

    expect(basis.basisId).toBe(
      basisIdFromCanonicalJson(
        canonicalJson({ versionId, docHash, requirementRev, surge, versions }),
      ),
    );
    expect(docHash).toBe(sha256Hex(canonicalJson(basis.input.doc)));
    expect(comparison?.basis).toMatchObject({
      basisId: basis.basisId,
      workloadHash: sha256Hex(canonicalJson(basis.effectiveWorkload)),
    });
  });

  it.todo(
    'a stored set with blocked, unpriced and resized options reloads byte-identical (needs E4-D3-04 with E1-D4-01 to E1-D4-03)',
  );
  it.todo(
    'a basis walk 1× → 3× → scale → swap → 1× applies the surge once and returns to the original basis ID (needs E4-D3-04 with E1-D4-02)',
  );
});
