import type { PolicyContext, ProposalRecord } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { layoutOf } from '../src/layout/elk.js';
import { draftSummary, propose } from '../src/proposal/propose.js';
import { seed, SYSTEMS } from './helpers.js';

const policy: PolicyContext = {
  source: 'proposed',
  requirementRev: null,
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: 'k',
};

describe('AIA-05 layout', () => {
  it.each(SYSTEMS)('%s gets the same coordinates on every call, in any node order', async (id) => {
    const doc = seed(id);
    const first = await layoutOf(doc);
    expect(await layoutOf(doc)).toEqual(first);
    expect(
      await layoutOf({ nodes: [...doc.nodes].reverse(), edges: [...doc.edges].reverse() }),
    ).toEqual(first);
    expect(Object.keys(first).sort()).toEqual(doc.nodes.map((n) => n.id).sort());
    // No two components on top of each other.
    const places = Object.values(first);
    for (const [i, a] of places.entries()) {
      for (const b of places.slice(i + 1)) {
        expect(Math.abs(a.x - b.x) >= 236 || Math.abs(a.y - b.y) >= 110).toBe(true);
      }
    }
  });
});

describe('AIA-05 checked proposal', () => {
  const store = () => {
    const saved: ProposalRecord[] = [];
    const unused = () => Promise.reject(new Error('not used'));
    return {
      saved,
      store: {
        saveProposal: (record: ProposalRecord) => {
          saved.push(record);
          return Promise.resolve('prp_aaaaaaaaaaaaaaaa');
        },
        saveCandidate: unused,
        saveReport: unused,
        saveAdvisorMessage: unused,
        saveFindings: unused,
        reviewOf: () => Promise.reject(new Error('not used')),
      },
    };
  };
  const job = {
    baseVersionId: null,
    baseline: null,
    destinationHeadVersionId: 'ver_aaaaaaaaaaaaaaaa',
  };

  it('is stored once with its check run, policy and origins, then announced', async () => {
    const { store: port, saved } = store();
    const doc = seed('i1');
    const { proposalId, event } = await propose(
      job,
      { store: port },
      {
        doc,
        inputOrigins: { '/workload/payloadKB': 'assumed', '/workload/rps': 'user' },
        versionOrigin: 'ai_draft',
        diffSummary: draftSummary(doc),
        checks: [{ gate: 'G2', status: 'pass' }],
        checkRunId: 'run_aaaaaaaaaaaaaaaa',
        policy,
      },
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      checkRunId: 'run_aaaaaaaaaaaaaaaa',
      policy,
      versionOrigin: 'ai_draft',
      destinationHeadVersionId: job.destinationHeadVersionId,
      baselineRunId: null,
      inputOrigins: { '/workload/payloadKB': 'assumed', '/workload/rps': 'user' },
    });
    expect(Object.keys(saved[0]!.proposedVersionDoc.layout)).toHaveLength(doc.nodes.length);
    expect(event).toEqual({
      type: 'partial_result',
      data: { kind: 'proposal', ref: proposalId },
    });
  });

  it('a template says that it is one', () => {
    const steady = seed('b4');
    delete steady.workload.peak;
    expect(draftSummary(steady)).toMatch(
      /^Drafted from the requirement for steady traffic \(it names no busy period\): \d+ components/,
    );
    steady.workload.peak = { multiplier: 3, durationSec: 7200, perMonth: 8 };
    expect(draftSummary(steady)).not.toContain('steady');
    expect(draftSummary(seed('b4'), { referenceId: 'B4', title: 'Booking marketplace' })).toMatch(
      /^Reference template B4, Booking marketplace: 22 components/,
    );
  });
});
