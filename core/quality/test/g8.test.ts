import type { GroundingReport } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { comparisonsOf, requiredDimensions, type TradeOffOption, tradeOffs } from '../src/index.js';

const option = (
  optionId: string,
  variants: string[],
  change: Partial<TradeOffOption> = {},
): TradeOffOption => ({
  optionId,
  kind: 'saved_version',
  patch: null,
  nodes: variants.map((variant) => ({ variant, config: {} })),
  ...change,
});
const move = (moveId: 'apigw_to_alb' | 'make_async_via_queue') => ({
  patch: { moves: [{ moveId, targetIds: ['gw'], params: {} }], sizing: [] },
});

describe('G8 trade-off coverage', () => {
  it.each([
    ['relational_nosql', [option('A', ['rdbms.postgres']), option('B', ['nosql.dynamodb'])]],
    ['compute_serverless', [option('A', ['compute.fargate']), option('B', ['serverless.lambda'])]],
    ['alb_nlb', [option('A', ['loadBalancer.alb']), option('B', ['loadBalancer.nlb'])]],
    ['apigw_alb', [option('A', ['apiGateway.http']), option('B', ['loadBalancer.alb'])]],
    ['apigw_alb', [option('A', [], move('apigw_to_alb'))]],
    ['sync_queue', [option('A', [], move('make_async_via_queue'))]],
    ['vertical_horizontal', [option('A', [], { kind: 'vertical' })]],
  ])('%s is recognised from what the options do', (comparison, options) => {
    expect(comparisonsOf(options)).toEqual([comparison]);
  });

  it('a component both options run is not a comparison', () => {
    const both = ['rdbms.postgres', 'nosql.dynamodb'];
    expect(comparisonsOf([option('A', both), option('B', both)])).toEqual([]);
  });

  const report = (prosCons: GroundingReport['accepted']['prosCons'], con: boolean) => ({
    accepted: { claimIds: [], prosCons, notes: [] },
    g8: [{ optionId: 'A', pro: true, con }],
  });
  const pro = {
    optionId: 'A',
    dimension: 'costStep',
    polarity: 'pro',
    factIds: ['f'],
    text: 't',
  } as const;

  it('a missing side fails with its option and rule', () => {
    const required = requiredDimensions([option('A', [], { kind: 'vertical' })]);
    const coverage = tradeOffs(report([{ ...pro, factIds: ['f'] }], false), required);
    expect(coverage.ok).toBe(false);
    expect(coverage.issues).toMatchObject([{ code: 'missing_con', ruleId: 'G8' }]);
  });

  it('dimensions without evidence are named; the comparison’s own figures are not', () => {
    const required = requiredDimensions([option('A', [], { kind: 'vertical' })]);
    const { ok, missingDimensions } = tradeOffs(
      report([{ ...pro, factIds: ['f'] }], true),
      required,
    );
    expect(ok).toBe(true);
    expect(missingDimensions.map((m) => m.dimension)).toEqual([
      'throughputCeiling',
      'blastRadius',
      'partitioningEffort',
      'resizeDowntime',
    ]);
  });

  it('an option is held to G8 even when no comparison set applies', () => {
    expect(requiredDimensions([option('A', []), option('B', [])]).map((r) => r.optionId)).toEqual(
      expect.arrayContaining(['A', 'B']),
    );
  });
});
