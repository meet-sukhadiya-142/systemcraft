import { readFileSync } from 'node:fs';
import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  groundingContextSchema,
  groundingReportSchema,
  type ClaimSet,
  type GroundingContext,
  type IssuedClaim,
} from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { allowList, ground, proseProblem } from '../src/index.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
const names = allowList(loaded.bundles.catalog, ['db1']);

const delta = (comparator: 'higher' | 'lower', metric = 'monthlyCost'): IssuedClaim => ({
  claimId: 'c2',
  subject: 'B compared with A',
  metric,
  optionId: 'B',
  unit: 'microUSD',
  comparator,
  operand: {
    kind: 'delta',
    scenarioSetId: 'scn_aaaaaaaaaaaaaaaa',
    deltaId: 'A-B-monthlyCost',
    from: { runId: 'run_aaaaaaaaaaaaaaaa', pointer: '/cost/totalMicroUsd' },
    to: { runId: 'run_bbbbbbbbbbbbbbbb', pointer: '/cost/totalMicroUsd' },
  },
});
const bind = (factId: string, optionId: string | null, dimension = 'costModel') => ({
  factId,
  optionId,
  dimension,
  variants: 'all' as const,
  conditions: [],
});
const ctx = (over: Partial<GroundingContext> = {}): GroundingContext =>
  groundingContextSchema.parse({
    issuedClaims: [delta('lower')],
    bindings: [bind('f1', null), bind('f1', 'B')],
    requiredDimensions: [],
    allowList: names,
    ...over,
  });
const note = (text: string, factIds: [string, ...string[]] = ['f1']): ClaimSet => ({
  claimIds: [],
  prosCons: [],
  notes: [{ kind: 'explain', text, factIds }],
});
const pro = (text: string, factId = 'f1', dimension = 'costModel'): ClaimSet => ({
  claimIds: [],
  prosCons: [{ optionId: 'B', dimension, polarity: 'pro', factIds: [factId], text }],
  notes: [],
});
const codes = (set: ClaimSet, context = ctx()) => {
  const report = ground(set, context);
  expect(groundingReportSchema.safeParse(report).error?.issues).toBeUndefined();
  return report.withheld.map((w) => w.code);
};

describe('G6 · model prose is qualitative (AIA-06)', () => {
  it.each([
    ['It would cost about $900/month.', 'raw_number'],
    ['Adds 12 ms.', 'raw_number'],
    ['Handles ２０００ requests.', 'raw_number'],
    ['Uses ½ the memory.', 'raw_number'],
    ['Claim c2 shows it.', 'raw_number'],
    ['This is twice as fast.', 'number_word'],
    ['It doubles the headroom.', 'number_word'],
    ['A tenfold gain.', 'number_word'],
    ['It finishes in two seconds.', 'number_word'],
    ['An order of magnitude simpler.', 'number_word'],
    ['DynamoDB is cheaper here.', 'metric_direction'],
    ['This lowers the monthly cost.', 'metric_direction'],
    ['Expect higher read latency.', 'metric_direction'],
    ['Latency is lower with a cache.', 'metric_direction'],
    ['The design is feasible.', 'verdict'],
    ['It stays within your budget.', 'verdict'],
    ['This is the best option.', 'verdict'],
    ['You should choose the queue.', 'verdict'],
    ['See https://example.com for details.', 'url'],
    ['See aws.amazon.com for details.', 'url'],
    ['It is {{eng:run/cost}}.', 'reference_syntax'],
    ['As [[kb:rds#writes]] says.', 'reference_syntax'],
    ['twi\u200bce as long', 'number_word'],
  ])('AIA-FR-11 withholds %j', (text, code) => {
    expect(codes(note(text))).toEqual([code]);
  });

  it.each([
    'S3 keeps the files while EC2 and HTTP/2 stay unchanged.',
    'An L7 load balancer in front of db1 routes by path.',
    'The cache returns stale items until they are invalidated.',
    'Writes still go to the primary, so replicas help reads only.',
    'More load balancers mean more parts to operate.',
    'Channels fail on their own, at the cost of more parts to run.',
    'A queue separates the user from slow work; the worker must be idempotent.',
  ])('AIA-FR-11 accepts %j', (text) => {
    expect(proseProblem(text, names)).toBeNull();
  });

  it('a digit beside an allowed name is still a number', () => {
    expect(proseProblem('S3 costs 5 a month', names)).toBe('raw_number');
    expect(proseProblem('S35', names)).toBe('raw_number');
  });

  it('AIA-FR-11 withholds an unissued claim ID and keeps the issued one', () => {
    const report = ground({ claimIds: ['c2', 'c99', 'c2'], prosCons: [], notes: [] }, ctx());
    expect(report.accepted.claimIds).toEqual(['c2']);
    expect(report.withheld).toEqual([{ path: '/claimIds/1', code: 'unissued_claim' }]);
    expect(report.status).toBe('repairable');
  });
});

describe('G7 · evidence is bound to where it is cited (AIA-06)', () => {
  it('AIA-FR-12 a fact without a binding for the option or dimension is withheld', () => {
    expect(codes(pro('Pays only for what is used.'))).toEqual([]);
    expect(codes(pro('Pays only for what is used.', 'f2'))).toEqual(['unbound_fact']);
    expect(codes(pro('Pays only for what is used.', 'f1', 'consistency'))).toEqual([
      'unbound_fact',
    ]);
    expect(codes(note('A plain statement.', ['f1', 'f2']))).toEqual(['unbound_fact']);
    // Bound to an option only: it says nothing about the question as a whole.
    expect(codes(note('A plain statement.', ['f3']), ctx({ bindings: [bind('f3', 'B')] }))).toEqual(
      ['unbound_fact'],
    );
  });

  it('T-09 a saving against an increase is a reversed direction', () => {
    const saving = pro('It saves on the monthly bill.');
    expect(codes(saving, ctx({ issuedClaims: [delta('higher')] }))).toEqual(['reversed_direction']);
    // Even the right direction is the renderer's to say.
    expect(codes(saving, ctx({ issuedClaims: [delta('lower')] }))).toEqual(['metric_direction']);
    expect(codes(pro('It is faster.'), ctx({ issuedClaims: [delta('higher', 'e2eMs')] }))).toEqual([
      'reversed_direction',
    ]);
  });

  it('an answer with nothing valid left is degraded', () => {
    expect(ground(note('It is 5.'), ctx()).status).toBe('degraded');
    expect(ground({ claimIds: [], prosCons: [], notes: [] }, ctx()).status).toBe('degraded');
    expect(ground(note('A plain statement.'), ctx()).status).toBe('pass');
  });

  it('reports which sides of the trade-off each option has', () => {
    const context = ctx({ requiredDimensions: [{ optionId: 'B', dimension: 'costModel' }] });
    expect(ground(pro('Pays only for what is used.'), context).g8).toEqual([
      { optionId: 'B', pro: true, con: false },
    ]);
  });

  it('the committed context fixture grounds its own claim', () => {
    const file = new URL('../../domain/fixtures/api/grounding-context.run.json', import.meta.url);
    const context = groundingContextSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(ground({ claimIds: ['c1'], prosCons: [], notes: [] }, context).status).toBe('pass');
  });
});
