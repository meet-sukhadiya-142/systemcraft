import {
  type ArchitectureDoc,
  type Bundles,
  canonicalJson,
  type OptionInput,
  type PolicyContext,
  type ScenarioBasis,
  scenarioComputationSchema,
  type ScenarioComputation,
} from '@systemcraft/domain';
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import nosqlFixture from '@systemcraft/domain/fixtures/api/scenario-set.compare-nosql.json' with { type: 'json' };
import policyFixture from '@systemcraft/domain/fixtures/api/scenario-set.compare-policy.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { compare, patchedDoc, swap } from '../src/index.js';
import { fixTarget } from '../src/nofit.js';
import {
  basisOf,
  bundles,
  copy,
  highAvailability,
  i1,
  noPolicy,
  nosqlOptions,
  policyOptions,
} from './helpers.js';

const version = { kind: 'version', versionId: 'ver_aaaaaaaaaaaaaaaa' } as const;
const saved = (optionKey: string, doc: ArchitectureDoc): OptionInput => ({
  optionKey,
  kind: 'saved_version',
  label: optionKey,
  ref: version,
  versionId: version.versionId,
  doc,
});
const run = (
  target: ScenarioBasis,
  options: readonly OptionInput[],
  policy: PolicyContext = noPolicy,
  from: Bundles = bundles,
) => {
  const set = compare(target, options, from, policy);
  expect(scenarioComputationSchema.safeParse(set).error).toBeUndefined();
  return set;
};
const hashes = (set: ScenarioComputation) =>
  set.options.map((o) => [o.inputHash, o.result?.valid ? o.result.resultHash : null]);

describe('SCN-06 S-NOSQL', () => {
  const target = basisOf(i1(), 3);
  const set = run(target, nosqlOptions());

  it('finds no option that fits and verifies the gateway swap as the next step', () => {
    expect(set.options.map((o) => o.optionKey)).toEqual(['A', 'B', 'C', 'D', 'next']);
    for (const option of set.options.slice(0, 4))
      expect(option.result?.valid && option.result.verdict.overall).toBe('INFEASIBLE');
    const { outcome, recommendation, ranking, noFit, deltas } = set.comparison;
    expect({ outcome, recommendation, ranking }).toEqual({
      outcome: 'no_fit',
      recommendation: null,
      ranking: null,
    });
    expect(noFit).toMatchObject({
      // Only C also resizes the App pool, so only its budget fails.
      closestOptionId: 'C',
      action: { kind: 'try_move', nodeId: 'gw', moveId: 'apigw_to_alb' },
    });
    const { action } = noFit!;
    const index = action.kind === 'try_move' ? Number(action.effectPointer.split('/').at(-1)) : -1;
    expect(deltas[index]).toMatchObject({ metric: 'monthlyCost', value: -7_125_600_000 });
    expect(deltas[index]?.operands.map((o) => o.optionKey)).toEqual(['C', 'next']);
  });

  it('keeps the trial out of eligibility, and still matches the fixture', () => {
    expect(set.comparison.eligibility.map((e) => e.optionId)).toEqual(['A', 'B', 'C', 'D']);
    expect(hashes(set)).toEqual(nosqlFixture.options.map((o) => [o.inputHash, o.resultHash]));
  });
});

describe('SCN-06 policy', () => {
  it('recommends the qualified design over a cheaper one that breaks a MUST', () => {
    const set = run(basisOf(i1()), policyOptions(), highAvailability);
    const [cheap, qualified] = set.options.map((o) => (o.result?.valid ? o.result : null));
    expect([cheap?.verdict.overall, qualified?.verdict.overall]).toEqual(['FEASIBLE', 'FEASIBLE']);
    const total = (r: typeof cheap) => (r?.cost.status === 'AVAILABLE' ? r.cost.totalMicroUsd : 0);
    expect(total(cheap!)).toBeLessThan(total(qualified!));
    expect(set.comparison).toMatchObject({
      outcome: 'recommended',
      recommendation: { optionId: 'B' },
      ranking: [{ optionId: 'B', rank: 1 }],
      eligibility: [
        { optionId: 'A', eligible: false, failedPredicates: ['high_availability'] },
        { optionId: 'B', eligible: true, failedPredicates: [] },
      ],
    });
    expect(hashes(set)).toEqual(policyFixture.options.map((o) => [o.inputHash, o.resultHash]));
  });

  it('withholds the recommendation when an eligible option has no price', () => {
    const [, qualified] = policyOptions();
    const prices = bundles.pricing.prices.filter((p) => !p.priceId.startsWith('chart.lb.'));
    const unpriced = { ...bundles, pricing: { ...bundles.pricing, prices } };
    const set = run(basisOf(i1()), [saved('A', i1()), qualified!], noPolicy, unpriced);
    expect(set.comparison.outcome).toBe('withheld');
    expect(set.comparison.recommendation).toBeNull();
    expect(set.comparison.withheld?.priceIssues.length).toBeGreaterThan(0);
  });
});

describe('SCN-06 blocked options', () => {
  const b4 = copy(b4Json);
  const gateway = b4.nodes.find((n) => n.type === 'apiGateway')!;
  const blockedSet = swap(
    basisOf(b4),
    { nodeId: gateway.id, target: 'loadBalancer.alb' },
    bundles,
    noPolicy,
  );
  const { blocked } = blockedSet.options[1]!;
  const blockedInput = (optionKey: string): OptionInput => ({
    optionKey,
    kind: 'swapped',
    label: 'Load balancer',
    ref: { kind: 'scenario_option', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', optionId: 'swapped' },
    doc: null,
    blocked: blocked!,
  });

  it('never evaluates, ranks or picks them, and marks them stale under newer requirements', () => {
    const target = { ...basisOf(b4), requirementRev: 2 };
    const set = run(target, [saved('A', b4), blockedInput('B'), blockedInput('C')]);
    expect(set.options.filter((o) => o.kind === 'saved_version')).toHaveLength(1);
    for (const option of set.options.slice(1, 3))
      expect(option).toMatchObject({ input: null, result: null, blocked: { stale: true } });
    expect(set.comparison.ranking?.map((r) => r.optionId) ?? []).not.toContain('B');
    expect(set.comparison.noFit?.closestOptionId ?? 'A').toBe('A');
    expect(run(basisOf(b4), [blockedInput('A')]).options[0]?.blocked?.stale).toBe(false);
  });

  it('has neither a recommendation nor a closest option when all are blocked', () => {
    expect(run(basisOf(b4), [blockedInput('A'), blockedInput('B')]).comparison).toMatchObject({
      outcome: 'all_blocked',
      recommendation: null,
      noFit: null,
      ranking: null,
      deltas: [],
    });
  });
});

describe('SCN-06 next step (A§13.1)', () => {
  const nextOf = (doc: ArchitectureDoc, multiplier = 1, policy = noPolicy) =>
    run(basisOf(doc, multiplier), [saved('A', doc)], policy).comparison.noFit;

  it('skips a blocked first move and tries the next', () => {
    const doc = i1();
    doc.nodes.find((n) => n.id === 'gw')!.variant = 'apiGateway.rest';
    // The hop is no plain pass-through, which only the move to a load balancer asks for.
    doc.edges.find((e) => e.source === 'gw')!.callsPerRequest = 1;
    const noFit = nextOf(doc);
    expect(noFit?.trials).toMatchObject([
      { moveId: 'apigw_to_alb', status: 'skipped' },
      { moveId: 'apigw_rest_to_http', status: 'evaluated' },
    ]);
    expect(noFit?.action).toMatchObject({ kind: 'try_move', moveId: 'apigw_rest_to_http' });
  });

  it('hands over to the Architect when no listed move helps', () => {
    const doc = i1();
    doc.nodes.find((n) => n.id === 'gw')!.config['usagePlans'] = true;
    const noFit = nextOf(doc);
    expect(noFit?.action).toEqual({ kind: 'run_architect' });
    expect(noFit?.trials.map((t) => t.status)).toEqual(['skipped', 'skipped']);
    // The dearest component is a resource with no listed budget fix.
    const bare = i1();
    bare.constraints.monthlyBudgetUsd = 1;
    bare.nodes.find((n) => n.id === 'db')!.config['storageGB'] = 60_000;
    expect(nextOf(bare)).toMatchObject({ action: { kind: 'run_architect' }, trials: [] });
  });

  it('never offers read replicas for a primary that its writes overload', () => {
    const doc = i1();
    doc.constraints.monthlyBudgetUsd = 100_000;
    doc.nodes.find((n) => n.id === 'app')!.config['replicas'] = 12;
    const target = basisOf(doc, 3);
    const result = run(target, [saved('A', doc)]).options[0]?.result;
    if (!result?.valid) throw new Error('invalid');
    expect(fixTarget(target.input, result, noPolicy, bundles)).toEqual({
      check: 'throughput',
      nodeId: 'db',
      site: 'primaryWrites',
    });
    const noFit = nextOf(doc, 3);
    expect(noFit?.trials.map((t) => t.moveId)).toEqual(['scale_vertical']);
    expect(noFit?.action).toMatchObject({ moveId: 'scale_vertical', nodeId: 'db' });
  });

  it('chooses the same design whatever the order of the options', () => {
    const target = basisOf(i1(), 3);
    const options = nosqlOptions();
    const forward = run(target, options).comparison;
    const backward = run(target, [...options].reverse()).comparison;
    expect(backward.noFit).toMatchObject({
      closestOptionId: forward.noFit?.closestOptionId,
      action: { kind: 'try_move', moveId: 'apigw_to_alb' },
    });
    expect(canonicalJson(run(target, options).comparison)).toBe(canonicalJson(forward));
  });
});

it('SCN-06 a stored option rebuilds the design it was computed from', () => {
  for (const option of nosqlOptions())
    expect(canonicalJson(patchedDoc(i1(), option.patch ?? null, bundles))).toBe(
      canonicalJson(option.doc),
    );
});
