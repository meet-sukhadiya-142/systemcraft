import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import type {
  ArchitectureDoc,
  ConfirmedRequirement,
  EdgeSpec,
  NodeSpec,
  ValidResult,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import b3 from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5 from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6 from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import {
  eligibility,
  evaluatePredicate,
  knowledgeSubset,
  loadDefaultKnowledge,
  policyFor,
  SAMPLE_REQUIREMENTS,
} from '@systemcraft/knowledge';
import { checklist, coverage } from '@systemcraft/quality';
import { describe, expect, it } from 'vitest';

// Module 10 KNW-07 and KNW-08 on the real engine: the seeds, the negative controls and the checklist rules that the
// pure packages test with stand-in results are run here on canonical results of the Appendix B samples. (The
// knowledge and quality packages may not import the engine, so these live with the server module.)

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('catalog bundles are invalid');
const bundles = loaded.bundles;
const knowledge = loadDefaultKnowledge();
if (!knowledge.ok) throw new Error('knowledge bundle is invalid');
const subset = knowledgeSubset(knowledge.knowledge);

const SAMPLES = { I1: i1, B3: b3, B4: b4, B5: b5, B6: b6 } as Record<string, ArchitectureDoc>;
const clone = <T>(value: T): T => structuredClone(value);

function run(doc: ArchitectureDoc): ValidResult {
  const result = evaluate({ doc }, bundles);
  if (!result.valid) throw new Error(`invalid: ${JSON.stringify(result.issues.slice(0, 3))}`);
  return result;
}

function requirementOf(sample: string, traits?: (t: string[]) => string[]): ConfirmedRequirement {
  const seeded = SAMPLE_REQUIREMENTS[sample]!;
  return {
    rev: 1,
    spec: clone(seeded.spec),
    traits: traits ? traits([...seeded.traits]) : [...seeded.traits],
    source: 'sample',
    confirmed: true,
    createdAt: '2026-12-23T00:00:00.000Z',
  };
}

function check(doc: ArchitectureDoc, requirement: ConfirmedRequirement | null) {
  const result = run(doc);
  const policy = policyFor(requirement, [], subset);
  return {
    result,
    policy,
    coverage: requirement ? coverage(requirement.spec, doc, result, subset, policy, bundles) : null,
    findings: checklist(doc, result, policy, subset, bundles),
    eligible: eligibility(doc, result, policy, bundles),
  };
}

const gap = (report: ReturnType<typeof check>['coverage'], capability: string) =>
  report?.capabilities.find((c) => c.id === capability && c.status === 'gap');

const node = (doc: ArchitectureDoc, id: string): NodeSpec => {
  const found = doc.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
};

const edge = (source: string, target: string, mode: 'sync' | 'async'): EdgeSpec => ({
  id: `${source}__${target}`,
  source,
  target,
  mode,
  carries: 'writes',
});

describe('KNW-07 · seeds and negative controls on the real engine', () => {
  it.each(['B3', 'B4', 'B5', 'B6'])(
    '%s covers every must and keeps every MUST and MUST NOT rule',
    (sample) => {
      const checked = check(SAMPLES[sample]!, requirementOf(sample));
      expect(checked.coverage).toMatchObject({ status: 'pass', mustCoverage: 1 });
      expect(checked.coverage?.rules?.filter((r) => r.status === 'violated')).toEqual([]);
      expect(checked.eligible).toMatchObject({ eligible: true, gaps: [], violations: [] });
    },
  );

  it("B.4's synchronous payment is covered with requires_sync_confirmation", () => {
    const checked = check(SAMPLES['B4']!, requirementOf('B4'));
    const payments = checked.coverage?.capabilities.find((c) => c.id === 'payments.checkout');
    expect(payments).toMatchObject({ status: 'covered' });
    expect(payments?.evidence).toContain('api__pay');
  });

  it('B.4 without requires_sync_confirmation is a payments.checkout gap on api__pay', () => {
    const requirement = requirementOf('B4', (t) =>
      t.filter((x) => x !== 'requires_sync_confirmation'),
    );
    const checked = check(SAMPLES['B4']!, requirement);
    expect(gap(checked.coverage, 'payments.checkout')?.reason).toMatch(/api__pay/);
    expect(checked.eligible.eligible).toBe(false);
  });

  it("a queue inserted on B.4's payment path violates TR-18", () => {
    const doc = clone(SAMPLES['B4']!);
    doc.nodes.push(
      {
        id: 'payq',
        type: 'queue',
        variant: 'queue.sqs',
        label: 'Payment queue',
        config: { dlq: true },
      },
      {
        id: 'payw',
        type: 'worker',
        variant: 'worker.fargate',
        label: 'Payment worker',
        config: {},
        policies: { retries: { max: 2, backoff: true }, circuitBreaker: true, idempotent: true },
      },
    );
    doc.edges = doc.edges.filter((e) => e.id !== 'api__pay');
    doc.edges.push(
      edge('api', 'payq', 'async'),
      edge('payq', 'payw', 'async'),
      edge('payw', 'pay', 'sync'),
    );
    const checked = check(doc, requirementOf('B4'));
    const tr18 = checked.coverage?.rules?.find((r) => r.ruleId === 'TR-18');
    expect(tr18).toMatchObject({ status: 'violated' });
    expect(checked.eligible.violations.map((v) => v.ruleId)).toContain('TR-18');
  });

  it("removing the DLQ from B.4's notification queue is a notifications.email gap naming the queue", () => {
    const doc = clone(SAMPLES['B4']!);
    node(doc, 'mailq').config['dlq'] = false;
    const checked = check(doc, requirementOf('B4'));
    expect(gap(checked.coverage, 'notifications.email')?.reason).toMatch(/mailq/);
  });

  it('B.5 retention exactly equal to the worst real drain time is a durability gap; one second more passes', () => {
    const doc = SAMPLES['B5']!;
    const result = run(doc);
    const drains = Object.values(result.regimes).map((r) => r.queues['stream']?.drainSec);
    const worst = Math.max(...drains.filter((d): d is number => typeof d === 'number'));
    expect(worst).toBeGreaterThan(0);
    const policy = policyFor(requirementOf('B5'), [], subset);
    // The predicate reads the configured retention against the pinned run's drain time.
    const withRetention = (retentionSec: number) => {
      const copy = clone(doc);
      node(copy, 'stream').config['retentionSec'] = retentionSec;
      return evaluatePredicate('no_data_loss', copy, result, policy, bundles);
    };
    expect(withRetention(worst)).toMatchObject({ status: 'fail' });
    expect(withRetention(worst).reason).toMatch(
      /stream retention is not above its worst drain time/,
    );
    expect(withRetention(worst + 1)).toMatchObject({ status: 'pass' });
  });

  it('a non-idempotent consumer of a durable buffer is a durability gap', () => {
    const doc = clone(SAMPLES['B5']!);
    node(doc, 'enrich').policies = { idempotent: false };
    const checked = check(doc, requirementOf('B5'));
    expect(gap(checked.coverage, 'durability.no_data_loss')?.reason).toMatch(/enrich/);
  });

  it('renaming a node to "payment" without the path is still a gap', () => {
    const doc = clone(SAMPLES['I1']!);
    node(doc, 'app').label = 'Payment service';
    const requirement: ConfirmedRequirement = {
      ...requirementOf('B4'),
      spec: {
        ...requirementOf('B4').spec,
        capabilities: [{ id: 'payments.checkout', level: 'must' }],
      },
      traits: ['payments'],
    };
    const checked = check(doc, requirement);
    expect(gap(checked.coverage, 'payments.checkout')).toBeDefined();
  });

  it('an empty spec is not assessed, never 100 %', () => {
    const requirement: ConfirmedRequirement = {
      ...requirementOf('B4'),
      spec: { ...requirementOf('B4').spec, capabilities: [] },
      traits: [],
    };
    const checked = check(SAMPLES['I1']!, requirement);
    expect(checked.coverage).toMatchObject({
      capabilities: [],
      mustCoverage: 'not_assessed',
      status: 'not_assessed',
    });
  });
});

describe('KNW-08 · checklist rules on the real samples', () => {
  const items = (sample: string, requirement = sample === 'I1' ? null : requirementOf(sample)) =>
    check(SAMPLES[sample]!, requirement).findings;

  it('COST-08 fires on I1 and B.3 and is suppressed on B.4 and B.6', () => {
    expect(
      items('I1')
        .filter((f) => f.item === 'COST-08')
        .map((f) => f.nodeIds),
    ).toEqual([['gw']]);
    expect(items('B3').some((f) => f.item === 'COST-08')).toBe(true);
    expect(items('B4').some((f) => f.item === 'COST-08')).toBe(false);
    expect(items('B6').some((f) => f.item === 'COST-08')).toBe(false);
  });

  it('REL-01 is an error on B.6 when a stateful tier is single-AZ, and a warning without high_availability', () => {
    const doc = clone(SAMPLES['B6']!);
    node(doc, 'tenantdb').config['deployment'] = 'singleAz';
    const rel = (requirement: ConfirmedRequirement) =>
      check(doc, requirement).findings.filter((f) => f.item === 'REL-01');
    expect(rel(requirementOf('B6'))).toEqual([
      expect.objectContaining({ severity: 'error', nodeIds: ['tenantdb'] }),
    ]);
    expect(rel(requirementOf('B6', (t) => t.filter((x) => x !== 'high_availability')))).toEqual([
      expect.objectContaining({ severity: 'warn', nodeIds: ['tenantdb'] }),
    ]);
    expect(items('B6').some((f) => f.item === 'REL-01')).toBe(false);
  });

  it('findings are sorted errors first and quote their thresholds', () => {
    const findings = items('B3');
    const ranks = findings.map((f) => ['error', 'warn', 'info'].indexOf(f.severity));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(findings.find((f) => f.item === 'SCL-04')).toMatchObject({
      severity: 'error',
      nodeIds: ['stock'],
      message: expect.stringMatching(/threshold: 95 %/),
    });
  });
});
