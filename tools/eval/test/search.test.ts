import type { CandidateEvent, PolicyContext, SearchSummary } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { certify, enumerate, inputAt, positionsPerBranch } from '@systemcraft/optimizer';
import { describe, expect, it } from 'vitest';
import { bundlesFor, design, type SearchCase, spaceOf } from '../b10/designs.js';
import { type OracleEntry, readOracle } from '../b10/generate.js';

// B4 and B10 (guide 18 §2.5): the optimizer's search against the committed brute-force answers.

const b10 = readOracle<{ cases: OracleEntry[] }>('b10/oracle.json').cases;
const b4 = readOracle<{ infeasible: OracleEntry[]; controls: OracleEntry[] }>('b4/oracle.json');

const policy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: '0'.repeat(64),
};

function search(c: SearchCase) {
  const doc = design(c, []);
  const bundles = bundlesFor(c);
  const space = { scopeId: 'scp_aaaaaaaaaaaaaaaa', ...spaceOf(c) };
  const rows: Omit<CandidateEvent, 'candidateId'>[] = [];
  const run = enumerate({ doc }, space, bundles, policy);
  let next = run.next();
  for (; !next.done; next = run.next())
    if (next.value.kind === 'candidate') rows.push(next.value.candidate);
  const summary: SearchSummary = next.value;
  const winner = rows.find(
    (r) => r.decision === 'kept' && r.inputHash === summary.winner?.inputHash,
  )?.position;
  const input = winner && inputAt({ doc }, space, winner, policy, bundles);
  const result = input && evaluate(input, bundles);
  const certification =
    summary.status === 'INCOMPLETE'
      ? null
      : certify({ doc }, space, bundles, policy, {
          status: summary.status,
          covered: summary.certificate?.covered ?? [],
          rows,
          ...(summary.winner ? { winnerInputHash: summary.winner.inputHash } : {}),
        });
  return { space, summary, winner, result, certification };
}

describe('T-24 search against the oracle', () => {
  it.each([...b10, ...b4.infeasible, ...b4.controls].map((e) => [e.case.id, e] as const))(
    '%s',
    (_, { case: c, expected }) => {
      const { space, summary, winner, result, certification } = search(c);
      expect(summary.status).toBe(expected.status);
      if (expected.status === 'INCOMPLETE') {
        expect(summary.certificate).toBeUndefined();
        return;
      }
      if (!certification?.certified) throw new Error(certification?.reason);
      expect(certification.branches.map((b) => b.branchId)).toEqual(
        expected.branches.map((b) => b.branchId),
      );
      expect(winner ?? null).toEqual(
        expected.winner && { branchId: expected.winner.branchId, index: expected.winner.index },
      );
      expect(summary.winner?.costMicroUsd ?? null).toBe(expected.minimumMicroUsd);
      if (result)
        expect(result).toMatchObject({
          verdict: { overall: 'FEASIBLE' },
          cost: { totalMicroUsd: expected.minimumMicroUsd },
        });
      expect(
        summary.limiting?.map(({ check, limiting, actual, target, unit }) => ({
          check,
          nodeId: limiting?.nodeId ?? null,
          actual,
          target,
          unit,
        })) ?? [],
      ).toEqual(expected.limiting);
      // The frontier decides the order the branches are settled in.
      const covered = [...(summary.certificate?.covered ?? [])].sort((a, b) =>
        a.branchId < b.branchId ? -1 : 1,
      );
      expect(covered).toEqual(
        expected.branches.map(({ branchId, positions }) => ({
          branchId,
          from: 0,
          to: positions,
          slice: 1,
        })),
      );
      expect(positionsPerBranch(space)).toBe(expected.branches[0]?.positions);
    },
  );
});
