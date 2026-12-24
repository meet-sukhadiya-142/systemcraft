import {
  canonicalJson,
  type PolicyContext,
  type ScenarioComputation,
  scenarioComputationSchema,
  type SwapTarget,
} from '@systemcraft/domain';
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b6Json from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { inputHash } from '@systemcraft/optimizer';
import { describe, expect, it } from 'vitest';
import { atSurge, patchedDoc, scaling, swap, swapProblem } from '../src/index.js';
import { writesAlone } from '../src/facts.js';
import { basisOf, bundles, copy, i1, noPolicy } from './helpers.js';

const scale = (nodeId: string, multiplier = 3, policy: PolicyContext = noPolicy) =>
  scaling(basisOf(i1(), multiplier), nodeId, bundles, policy)!;
const pick = (set: ScenarioComputation, key: string) => {
  const option = set.options.find((o) => o.optionKey === key);
  const result = option?.result?.valid ? option.result : null;
  if (!option || !result) throw new Error(`${key} has no result`);
  return { option, result, db: result.regimes.baseline.nodes['db'] };
};
const costDelta = (set: ScenarioComputation, to: string) =>
  set.comparison.deltas.find((d) => d.deltaId === `baseline-${to}-monthlyCost`)?.value;

const SWAPS: readonly SwapTarget[] = [
  { nodeId: 'db', target: 'nosql.dynamodb' },
  { nodeId: 'app', target: 'serverless.lambda' },
  { edgeId: 'app__db', target: 'queueWorker' },
  { nodeId: 'gw', target: 'loadBalancer.alb' },
];

describe('SCN-05 scaling PostgreSQL at 3×', () => {
  const set = scale('db');

  it('judges each option against its own size at the same demand', () => {
    expect(scenarioComputationSchema.safeParse(set).error).toBeUndefined();
    expect(set.options.slice(0, 4).map((o) => o.optionKey)).toEqual([
      'baseline',
      'vertical',
      'horizontal',
      'hybrid',
    ]);
    for (const [key, writes] of [
      ['baseline', 1.2],
      ['vertical', 0.4],
      ['horizontal', 1.2],
    ] as const) {
      const { result, db } = pick(set, key);
      expect(writesAlone(result, 'db'), key).toBeCloseTo(writes, 9);
      expect(db?.offered, key).toMatchObject({ readRps: 600, writeRps: 600 });
    }
    expect(pick(set, 'baseline').db?.rho).toBeCloseTo(2.4, 9);
    expect(pick(set, 'vertical').db?.rho).toBeCloseTo(0.8, 9);
  });

  it('picks the smallest tier that clears Critical', () => {
    expect(pick(set, 'vertical').option.patch?.sizing).toEqual([
      { nodeId: 'db', tier: 'sql.medium', replicas: 0 },
    ]);
    expect(costDelta(set, 'vertical')).toBe(75_190_000);
    expect(pick(set, 'hybrid').option.patch).toEqual(pick(set, 'vertical').option.patch);
  });

  it('says that replicas cannot fix a write-bound primary', () => {
    const { option, result } = pick(set, 'horizontal');
    expect(option.patch?.sizing).toEqual([{ nodeId: 'db', tier: 'sql.small', replicas: 1 }]);
    expect(option.notes[0]).toBe('cannot fix: writes are bound to the primary (1.20)');
    expect(result.derivations['/regimes/baseline/nodes/db/utilisation/replica']?.value).toBeCloseTo(
      0.5,
      9,
    );
  });

  it('respects locks, and has no answer for a node without sizes', () => {
    const tier = scale('db', 3, { ...noPolicy, locks: [{ nodeId: 'db', what: 'tier' }] });
    expect(tier.options.map((o) => o.optionKey)).not.toContain('vertical');
    expect(scaling(basisOf(i1(), 3), 'gw', bundles, noPolicy)).toBeNull();
  });

  it('reports the figures at the threshold for a pool', () => {
    const app = scale('app');
    expect(pick(app, 'horizontal').option.patch?.sizing[0]).toMatchObject({ replicas: 7 });
    expect(
      app.comparison.deltas.filter((d) => d.metric === 'nodeMaxRps').map((d) => d.toOptionId),
    ).toEqual(['vertical', 'horizontal', 'hybrid']);
  });
});

describe('SCN-05 swaps', () => {
  it('gives the as-built, swapped and resized designs for each brief swap', () => {
    for (const target of SWAPS) {
      const set = swap(basisOf(i1(), 3), target, bundles, noPolicy);
      expect(scenarioComputationSchema.safeParse(set).error).toBeUndefined();
      expect(set.options.slice(0, 3).map((o) => o.kind)).toEqual([
        'baseline',
        'swapped',
        'swapped_sized',
      ]);
      const sized = pick(set, 'swapped_sized').result.verdict.checks;
      expect(sized.filter((c) => c.check !== 'budget' && c.status !== 'PASS')).toEqual([]);
    }
  });

  it('recommends I1 without its gateway at $946.14', () => {
    const set = swap(basisOf(i1()), SWAPS[3]!, bundles, noPolicy);
    expect(set.comparison.recommendation).toEqual({ optionId: 'swapped' });
    expect(costDelta(set, 'swapped')).toBe(946_140_879 - 3_341_340_879);
    expect(pick(set, 'swapped').result.regimes.baseline.latency.e2eMs).toBeCloseTo(35.45, 2);
  });

  it('resizes nothing unrelated: at 1× the other sizes stay', () => {
    const set = swap(basisOf(i1()), SWAPS[0]!, bundles, noPolicy);
    expect(pick(set, 'swapped_sized').option.patch?.sizing).toEqual([]);
  });

  it('keeps a blocked swap visible, with its rule and nothing evaluated', () => {
    for (const json of [b4Json, b6Json]) {
      const doc = copy(json);
      const gateway = doc.nodes.find((n) => n.type === 'apiGateway')!;
      const target: SwapTarget = { nodeId: gateway.id, target: 'loadBalancer.alb' };
      const set = swap(basisOf(doc), target, bundles, noPolicy);
      expect(set.options.find((o) => o.optionKey === 'swapped')).toMatchObject({
        patch: null,
        input: null,
        result: null,
        blocked: {
          ruleId: 'apigw_to_alb',
          factIds: ['apigw-usage-plans'],
          attempted: { kind: 'swap', ...target },
        },
      });
      expect(set.options.map((o) => o.kind)).not.toContain('swapped_sized');
    }
    const sync = { ...noPolicy, traits: ['requires_sync_confirmation' as const] };
    const queue = swap(basisOf(i1()), SWAPS[2]!, bundles, sync as PolicyContext);
    expect(queue.options[1]?.blocked?.ruleId).toBe('TR-18');
  });

  it('asks DynamoDB for strong reads where they are required', () => {
    const strong = { ...noPolicy, traits: ['strong_consistency'] } as PolicyContext;
    const doc = pick(swap(basisOf(i1()), SWAPS[0]!, bundles, strong), 'swapped').option.input?.doc;
    expect(doc?.nodes.find((n) => n.id === 'db')?.config['readConsistency']).toBe('strong');
  });

  it('offers only the swaps in the menu', () => {
    for (const target of SWAPS) expect(swapProblem(i1(), target)).toBeNull();
    expect(swapProblem(i1(), { nodeId: 'db', target: 'rdbms.aurora' })).toMatch(
      /cannot be swapped/,
    );
    expect(swapProblem(i1(), { nodeId: 'gone', target: 'nosql.dynamodb' })).toMatch(/not in/);
    expect(swapProblem(i1(), { edgeId: 'client__gw', target: 'queueWorker' })).not.toBeNull();
  });
});

describe('SCN-05 basis', () => {
  it('applies the surge once to every option and returns to the first basis at 1×', () => {
    const one = basisOf(i1());
    const three = atSurge(one, { kind: 'surge', multiplier: 3, mode: 'sustained' }, bundles);
    const sets = [
      scaling(three, 'db', bundles, noPolicy)!,
      ...SWAPS.map((target) => swap(three, target, bundles, noPolicy)),
    ];
    for (const { options } of sets)
      for (const option of options) {
        const doc = patchedDoc(one.input.doc, option.patch, bundles)!;
        expect(inputHash({ doc, scenario: three.surge! }, bundles)).toBe(option.inputHash);
      }
    expect(atSurge(three, null, bundles).basisId).toBe(one.basisId);
    expect(canonicalJson(scaling(three, 'db', bundles, noPolicy))).toBe(canonicalJson(sets[0]));
  });
});
