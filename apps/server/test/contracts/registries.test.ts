import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { catalogData } from '@systemcraft/catalog/data';
import { MOVE_IDS } from '@systemcraft/domain';

// CONTRACTS §10 check 8 at fixture level (DAILY-PLAN §1.1, real from D4): every move ID the committed catalog data
// names is in the domain MoveId union. The data is read raw, before loadBundles, so a typo is named here rather than
// only refusing the server's start. The A§9.7.1 fixes table and the checklist predicates do not exist yet.

const MoveRefs = z.object({
  moves: z.array(z.object({ moveId: z.string() })),
  swapMatrix: z.array(z.object({ moveId: z.string() })),
});

const known: ReadonlySet<string> = new Set(MOVE_IDS);
const { moves, swapMatrix } = MoveRefs.parse(catalogData.catalog);

describe('Check 8 · registries (fixture-level until D4)', () => {
  it('names only MoveId members in the catalog move library and the swap matrix', () => {
    // The D1 swap matrix is still empty (E1-D4-02 fills it); the move library is not.
    expect(moves.length).toBeGreaterThan(0);
    const named = [...moves, ...swapMatrix].map((entry) => entry.moveId);
    expect(named.filter((id) => !known.has(id))).toEqual([]);
  });

  it.todo(
    'every key of the A§9.7.1 fixes table is a valid FixKey and every move it lists is a MoveId (needs E1-D4-03)',
  );
  it.todo(
    'every checklist predicateId exists in the evaluator registry and every fix.moveId is a MoveId (needs E4-D4-02 with E1-D3-05)',
  );
});
