// D-47 removed the external system from the palette; these legacy documents set its old defaults.
import type { KnowledgeSubset, RequirementSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluatePredicate } from '../src/evaluate-predicate.js';
import {
  eligibility,
  policyDigest,
  policyFor,
  proposedPolicy,
  RESULT_PREDICATES,
} from '../src/policy.js';
import { PREDICATES } from '../src/predicates/index.js';
import { deriveTraits } from '../src/traits.js';
import { rawFromDisk } from './disk.js';
import { bundles, design, result } from './helpers.js';

// KNW-07 · PolicyContext built per request or job (CONTRACTS §3.5), its digest, the hard block (KNW-FR-14), and
// deriveTraits (KNW-FR-04).

const raw = rawFromDisk();
const k = {
  digest: 'd'.repeat(64),
  traits: raw.traits,
  rules: raw.rules,
  capabilities: raw.capabilities,
  checklist: raw.checklist,
} as KnowledgeSubset;

const spec = (
  capabilities: [string, 'must' | 'should'][],
  domain: RequirementSpec['domain'] = 'generic',
): RequirementSpec => ({
  domain,
  summary: 'test',
  capabilities: capabilities.map(([id, level]) => ({ id, level })),
  stated: [],
  unmapped: [],
  assumptions: [],
});

describe('policyFor', () => {
  it('no requirement: source none, nothing to enforce, the knowledge digest pinned', () => {
    const p = policyFor(null, [{ nodeId: 'gw', what: 'variant' }], k);
    expect(p).toEqual({
      requirementRev: null,
      source: 'none',
      capabilities: [],
      traits: [],
      rules: [],
      locks: [{ nodeId: 'gw', what: 'variant' }],
      knowledgeDigest: k.digest,
    });
  });

  it('keeps MUST and MUST NOT rules whose traits are active, plus a confirmed capability’s rules', () => {
    const p = policyFor(
      {
        rev: 3,
        confirmed: true,
        traits: ['flash_sale', 'requires_sync_confirmation', 'not_a_trait'],
        spec: spec([['jobs.scheduled', 'must']]),
      },
      [],
      k,
    );
    expect(p.source).toBe('confirmed');
    expect(p.traits).toEqual(['flash_sale', 'requires_sync_confirmation']);
    // TR-02 (flash_sale), TR-08 (jobs.scheduled, even without scheduled_jobs), TR-18 (MUST NOT); TR-03 is SHOULD.
    expect(p.rules.map((r) => r.ruleId)).toEqual(['TR-02', 'TR-08', 'TR-18']);
    expect(p.capabilities).toEqual([
      { id: 'jobs.scheduled', level: 'must', predicateId: 'scheduler_worker' },
    ]);
  });

  it('an unconfirmed revision is proposed; unknown capabilities are dropped', () => {
    const p = policyFor(
      { rev: 1, confirmed: false, traits: [], spec: spec([['no.such', 'must']]) },
      [],
      k,
    );
    expect(p.source).toBe('proposed');
    expect(p.capabilities).toEqual([]);
  });
});

describe('proposedPolicy never weakens the confirmed policy', () => {
  const confirmed = policyFor(
    { rev: 2, confirmed: true, traits: ['payments'], spec: spec([['payments.checkout', 'must']]) },
    [],
    k,
  );

  it('adds the extraction and keeps every confirmed must and rule', () => {
    const draft = proposedPolicy(
      confirmed,
      {
        spec: spec([
          ['payments.checkout', 'should'],
          ['notifications.email', 'must'],
        ]),
        traits: ['notifications'],
      },
      k,
    );
    expect(draft.source).toBe('proposed');
    expect(draft.requirementRev).toBe(2);
    expect(draft.capabilities.map((c) => [c.id, c.level])).toEqual([
      ['notifications.email', 'must'],
      ['payments.checkout', 'must'],
    ]);
    expect(draft.rules.map((r) => r.ruleId)).toEqual(['TR-04', 'TR-05', 'TR-07']);
  });
});

describe('policyDigest', () => {
  it('is the canonical SHA-256 of the whole policy, independent of array order', () => {
    const p = policyFor(
      { rev: 1, confirmed: true, traits: ['payments', 'flash_sale'], spec: spec([]) },
      [],
      k,
    );
    const shuffled = { ...p, traits: [...p.traits].reverse(), rules: [...p.rules].reverse() };
    expect(policyDigest(p)).toMatch(/^[0-9a-f]{64}$/);
    expect(policyDigest(shuffled)).toBe(policyDigest(p));
    expect(policyDigest({ ...p, requirementRev: 2 })).not.toBe(policyDigest(p));
  });
});

describe('blockedByDesign: what a search may rule out unevaluated', () => {
  it('no other predicate changes its answer when an engine result is given', () => {
    const doc = design(
      [
        ['client', 'client.web'],
        ['api', 'compute.fargate'],
        ['q', 'queue.sqs'],
        ['w', 'worker.fargate', {}, { idempotent: true }],
        ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
      ],
      ['client->api sync both', 'api->q async writes', 'q->w async writes', 'w->db sync writes'],
    );
    const policy = policyFor(null, [], k);
    for (const id of Object.keys(PREDICATES).filter((p) => !RESULT_PREDICATES.has(p)))
      expect(evaluatePredicate(id, doc, null, policy, bundles).status, id).toBe(
        evaluatePredicate(id, doc, result(), policy, bundles).status,
      );
  });
});

describe('eligibility: the hard block (KNW-FR-14)', () => {
  it('a must-capability gap or a violated MUST NOT rule makes a design ineligible', () => {
    const doc = design(
      [
        ['client', 'client.web'],
        ['api', 'compute.fargate'],
        ['q', 'queue.sqs'],
        [
          'w',
          'worker.fargate',
          {},
          { idempotent: true, retries: { max: 2, backoff: true }, circuitBreaker: true },
        ],
        ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
        ['pay', 'external.payment', { timeoutMs: 3000 }],
      ],
      [
        'client->api sync both',
        'api->q async writes',
        'q->w async writes',
        'w->db sync writes',
        'w->pay sync writes',
      ],
    );
    const withoutSync = policyFor(
      {
        rev: 1,
        confirmed: true,
        traits: ['payments'],
        spec: spec([['payments.checkout', 'must']]),
      },
      [],
      k,
    );
    expect(eligibility(doc, result(), withoutSync, bundles).eligible).toBe(true);
    const withSync = policyFor(
      {
        rev: 1,
        confirmed: true,
        traits: ['payments', 'requires_sync_confirmation'],
        spec: spec([['payments.checkout', 'must']]),
      },
      [],
      k,
    );
    const blocked = eligibility(doc, result(), withSync, bundles);
    expect(blocked.eligible).toBe(false);
    expect(blocked.gaps.map((g) => g.capabilityId)).toEqual(['payments.checkout']);
    expect(blocked.violations.map((v) => [v.ruleId, v.level])).toEqual([['TR-18', 'MUST_NOT']]);
  });
});

describe('deriveTraits (KNW-FR-04)', () => {
  const doc = design([['stock', 'nosql.dynamodb', { hotKeyShare: 0.3 }]], []);

  it('derives workload, capability and design traits in code', () => {
    expect(
      deriveTraits(spec([['payments.checkout', 'must']], 'flash_sale'), doc, {
        rps: 2000,
        readShare: 0.7,
        payloadKB: 2,
        peak: { multiplier: 10, durationSec: 900, perMonth: 8 },
      }),
    ).toEqual([
      'bursty_traffic',
      'flash_sale',
      'hot_keys',
      'idempotency_required',
      'payments',
      'read_heavy',
    ]);
  });

  it('derives batch, tenancy, payload and low-baseline spiky traits', () => {
    expect(
      deriveTraits(spec([]), design([], []), {
        rps: 20,
        readShare: 0.2,
        payloadKB: 512,
        peak: { multiplier: 6, durationSec: 60, perMonth: 30 },
        batch: { records: 10, windowSec: 60, runsPerMonth: 30 },
        tenants: { count: 500, topTenantShare: 0.15 },
      }),
    ).toEqual([
      'batch_ingestion',
      'bursty_traffic',
      'completion_window',
      'large_payloads',
      'low_baseline_spiky',
      'multi_tenant',
      'noisy_neighbor',
      'write_heavy',
    ]);
  });

  it('a steady workload with no peak is steady traffic', () => {
    expect(
      deriveTraits(spec([]), design([], []), { rps: 100, readShare: 0.5, payloadKB: 1 }),
    ).toEqual(['steady_traffic']);
  });
});
