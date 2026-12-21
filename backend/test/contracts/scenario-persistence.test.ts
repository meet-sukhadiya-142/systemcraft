import { describe, expect, it } from 'vitest';
import {
  ScenarioSet,
  basisIdFromCanonicalJson,
  canonicalJson,
  sha256Hex,
} from '@systemcraft/domain';
import stored from '@systemcraft/domain/fixtures/scenario-set.surge.i1.json' with { type: 'json' };

// CONTRACTS §10 check 10 at fixture level (ROADMAP §2, real from Stage 4): the stored surge ScenarioSet for I1 (ENG-02)
// reloads byte-identical, and its basis is the content-addressed key every option forks from (CONTRACTS §3.4). The
// options it lacks (blocked, unpriced, resized) and the basis walk arrive with the Stage 4 scenario work (module 12).

describe('Check 10 · scenario persistence (fixture-level until Stage 4)', () => {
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
    'a stored set with blocked, unpriced and resized options reloads byte-identical (needs SCN-02 with SCN-04 and SCN-05)',
  );
  it.todo(
    'a basis walk 1× → 3× → scale → swap → 1× applies the surge once and returns to the original basis ID (needs SCN-02 with SCN-05)',
  );
});
