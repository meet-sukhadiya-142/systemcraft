import {
  issuedClaimSchema,
  renderedAnswerSchema,
  type ArchitectureDoc,
  type ClaimSet,
  type Delta,
  type Fact,
  type Knowledge,
  type ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { defaultRawKnowledge } from '@systemcraft/knowledge';
import { allowList, ground } from '@systemcraft/quality';
import { describe, expect, it } from 'vitest';
import {
  bindConceptFacts,
  bindFacts,
  CLAIM_CATALOG_MAX,
  claimCatalog,
  issueClaims,
  renderAnswer,
  renderCited,
  renderPrice,
} from '../src/index.js';
import { bundles, seed } from './helpers.js';

const run = (doc: ArchitectureDoc): ValidResult => {
  const result = evaluate({ doc }, bundles);
  if (!result.valid) throw new Error(JSON.stringify(result.issues));
  return result;
};
const cards = defaultRawKnowledge().cards as Knowledge['cards'];
const fact = (id: string): Fact => {
  const found = cards.flatMap((c) => c.facts).find((f) => f.factId === id);
  if (!found) throw new Error(id);
  return found;
};

const A = 'run_aaaaaaaaaaaaaaaa';
const B = 'run_bbbbbbbbbbbbbbbb';
const i1 = seed('i1');
/** The brief's ingress swap: I1 without its API gateway. */
const alb: ArchitectureDoc = {
  ...i1,
  nodes: i1.nodes.filter((n) => n.id !== 'gw'),
  edges: i1.edges
    .filter((e) => e.source !== 'gw')
    .map((e) => (e.target === 'gw' ? { ...e, id: 'client__lb', target: 'lb' } : e)),
};
const runs = [
  { runId: A, result: run(i1), optionId: 'A' },
  { runId: B, result: run(alb), optionId: 'B' },
];
const cost = (result: ValidResult) =>
  result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : NaN;
const costDelta = (from: 0 | 1, to: 0 | 1): Delta => ({
  deltaId: `${runs[from]!.optionId}-${runs[to]!.optionId}-monthlyCost`,
  metric: 'monthlyCost',
  unit: 'microUSD',
  fromOptionId: runs[from]!.optionId,
  toOptionId: runs[to]!.optionId,
  value: cost(runs[to]!.result) - cost(runs[from]!.result),
  formula: 'to − from',
  operands: [from, to].map((i) => ({ runId: runs[i]!.runId, pointer: '/cost/totalMicroUsd' })),
});
const issue = (deltas: Delta[] = []) =>
  issueClaims(runs, { scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', deltas });
const plain = (segments: { kind: string }[]) =>
  segments.map((s) => ('text' in s ? s.text : 'display' in s ? s.display : '')).join('');

const answer = (set: Partial<ClaimSet>, deltas: Delta[] = [costDelta(0, 1)]) => {
  const issued = issue(deltas);
  const facts = [fact('ddb-on-demand-idle')];
  const report = ground(
    { claimIds: [], prosCons: [], notes: [], ...set },
    {
      issuedClaims: issued,
      bindings: bindConceptFacts(facts),
      requiredDimensions: [],
      allowList: allowList(bundles.catalog),
    },
  );
  const names = { A: 'I1', B: 'ALB only', db: 'Orders DB' };
  return renderedAnswerSchema.parse(
    renderAnswer(report, { issued, runs, facts, names }, 'fixture'),
  );
};

describe('issued claims (AIA-06)', () => {
  it('AIA-FR-09 every claim has an opaque ID, one operand and no value', () => {
    const issued = issue([costDelta(0, 1)]);
    for (const claim of issued) expect(issuedClaimSchema.parse(claim)).toEqual(claim);
    expect(new Set(issued.map((c) => c.claimId)).size).toBe(issued.length);
    expect(JSON.stringify(issued)).not.toContain(String(cost(runs[0]!.result)));
    expect(issued.at(-1)).toMatchObject({
      metric: 'monthlyCost',
      optionId: 'B',
      comparator: 'lower',
      operand: { kind: 'delta', from: { runId: A }, to: { runId: B } },
    });
    expect(issue([costDelta(0, 1)])).toEqual(issued);
  });

  it('a delta without a value or a run issues nothing', () => {
    const count = issue().length;
    expect(issue([{ ...costDelta(0, 1), value: null }])).toHaveLength(count);
    const elsewhere = { runId: 'run_cccccccccccccccc', pointer: '/cost/totalMicroUsd' };
    const [from] = costDelta(0, 1).operands;
    expect(issue([{ ...costDelta(0, 1), operands: [from!, elsewhere] }])).toHaveLength(count);
  });

  it('AIA-FR-10 the planner catalog is bounded, carries no values and puts named subjects first', () => {
    const doc = seed('b3');
    const result = run(doc);
    const claims = issueClaims([{ runId: A, result }]);
    expect(claims.length).toBeGreaterThan(CLAIM_CATALOG_MAX);
    const catalog = claimCatalog(claims, 'Why is orderw so busy?', doc.nodes, result);
    expect(catalog).toHaveLength(CLAIM_CATALOG_MAX);
    expect(catalog[0]?.subject).toBe('orderw');
    const first = catalog.findIndex((e) => e.subject !== 'orderw');
    // B.3 fails its peak: failed checks and bottlenecks follow the named subject.
    const failed = claims.filter((c) => c.comparator === 'violates').map((c) => c.claimId);
    expect(failed.length).toBeGreaterThan(0);
    const ids = catalog.map((e) => e.claimId);
    expect(failed.every((id) => ids.includes(id))).toBe(true);
    expect(ids.indexOf(failed[0]!)).toBeGreaterThanOrEqual(first);
    for (const entry of catalog) {
      expect(
        Object.keys(entry).every((k) => ['claimId', 'subject', 'metric', 'regime'].includes(k)),
      ).toBe(true);
    }
  });
});

describe('fact bindings (AIA-06)', () => {
  const table = (capacityMode: string) => ({
    ...i1,
    nodes: [
      {
        id: 'table',
        type: 'nosql' as const,
        variant: 'nosql.dynamodb' as const,
        label: 'Table',
        config: { capacityMode },
      },
    ],
  });
  const options = [
    { optionId: 'onDemand', doc: table('onDemand') },
    { optionId: 'provisioned', doc: table('provisioned') },
    { optionId: 'postgres', doc: i1 },
  ];

  it('AIA-FR-12 a fact binds only to options running its variant in its mode', () => {
    const bindings = bindFacts([fact('ddb-on-demand-idle')], options, bundles.catalog, cards);
    expect(bindings.map((b) => b.optionId)).toEqual([null, 'onDemand']);
  });

  it('catalog defaults count as settings', () => {
    const doc = { ...i1, nodes: [{ ...table('onDemand').nodes[0]!, config: {} }] };
    const bindings = bindFacts(
      [fact('ddb-on-demand-idle')],
      [{ optionId: 'default', doc }],
      bundles.catalog,
      cards,
    );
    expect(bindings.map((b) => b.optionId)).toEqual([null, 'default']);
  });

  it('AIA-FR-12 an on-demand fact cited as a pro of the provisioned option is withheld', () => {
    const bindings = bindFacts([fact('ddb-on-demand-idle')], options, bundles.catalog, cards);
    const cite = (optionId: string) =>
      ground(
        {
          claimIds: [],
          notes: [],
          prosCons: [
            {
              optionId,
              dimension: 'costModel',
              polarity: 'pro',
              factIds: ['ddb-on-demand-idle'],
              text: 'An idle table is not charged for throughput.',
            },
          ],
        },
        { issuedClaims: [], bindings, requiredDimensions: [], allowList: [] },
      );
    expect(cite('onDemand').withheld).toEqual([]);
    expect(cite('provisioned').withheld).toEqual([{ path: '/prosCons/0', code: 'unbound_fact' }]);
  });
});

describe('renderer (AIA-06)', () => {
  const deltaId = (deltas: Delta[]) => issue(deltas).at(-1)!.claimId;

  it('T-08 a saving shows both original values behind one figure', () => {
    const deltas = [costDelta(0, 1)];
    const rendered = answer({ claimIds: [deltaId(deltas)] }, deltas);
    expect(plain(rendered.segments)).toBe('ALB only saves $2,395.20 a month compared with I1.');
    expect(rendered.segments[1]).toMatchObject({
      kind: 'metric',
      links: [
        { runId: A, pointer: '/cost/totalMicroUsd' },
        { runId: B, pointer: '/cost/totalMicroUsd' },
      ],
    });
    expect(rendered.withheldClaims).toBe(0);
  });

  it('T-09 the direction word follows the sign of the delta', () => {
    const deltas = [costDelta(1, 0)];
    const rendered = answer({ claimIds: [deltaId(deltas)] }, deltas);
    expect(plain(rendered.segments)).toBe(
      'I1 costs $2,395.20 more a month compared with ALB only.',
    );
  });

  it('T-08 a run value links to the pinned run and a check names its target', () => {
    const issued = issue();
    const find = (metric: string, subject: string, comparator?: string) =>
      issued.find(
        (c) =>
          c.optionId === 'A' &&
          c.metric === metric &&
          c.subject === subject &&
          c.comparator === comparator,
      )!.claimId;
    const utilisation = answer({ claimIds: [find('utilisation', 'db')] });
    expect(plain(utilisation.segments)).toBe('I1, Orders DB: utilisation is 80%.');
    expect(utilisation.segments[1]).toMatchObject({
      links: [{ runId: A, pointer: '/regimes/baseline/nodes/db/rho' }],
    });
    const budget = answer({ claimIds: [find('budget', 'design', 'violates')] });
    expect(plain(budget.segments)).toBe(
      'I1: monthly cost is $3,341.34, which violates the target of $1,500.00.',
    );
  });

  it('a valid note renders with its citation, and withheld items are counted', () => {
    const note = (text: string): ClaimSet['notes'][number] => ({
      kind: 'explain',
      text,
      factIds: ['ddb-on-demand-idle'],
    });
    const rendered = answer({
      claimIds: ['c999'],
      notes: [
        note('An idle table is not charged for throughput.'),
        note('It would cost about $900/month.'),
        note('This is twice as fast.'),
        note('See https://example.com.'),
      ],
    });
    expect(rendered.withheldClaims).toBe(4);
    expect(rendered.segments).toEqual([
      { kind: 'text', text: 'An idle table is not charged for throughput.' },
      {
        kind: 'citation',
        factId: 'ddb-on-demand-idle',
        cardId: fact('ddb-on-demand-idle').cardId,
        sourceUrl: fact('ddb-on-demand-idle').sourceUrl,
      },
    ]);
    expect(renderCited({ text: 'Unknown', factIds: ['nope'] }, [])).toBeNull();
  });

  it('T-08 every scalar claim of the five systems renders with a link', () => {
    for (const id of ['i1', 'b3', 'b4', 'b5', 'b6'] as const) {
      const own = [{ runId: A, result: run(seed(id)) }];
      const issued = issueClaims(own);
      const accepted = { claimIds: issued.map((c) => c.claimId), prosCons: [], notes: [] };
      const { segments, withheldClaims } = renderAnswer(
        { accepted, withheld: [] },
        { issued, runs: own, facts: [] },
        'fixture',
      );
      expect(withheldClaims, id).toBe(0);
      const text = segments
        .filter((s) => s.kind === 'text')
        .map((s) => s.text)
        .join('');
      const bare = seed(id).nodes.reduce((t, n) => t.replaceAll(n.id, ''), text);
      // Digits appear only inside linked metric segments.
      expect(bare, id).not.toMatch(/\d/);
    }
  });

  it('a price carries its official URL and retrieval date', () => {
    const result = runs[0]!.result;
    if (result.cost.status !== 'AVAILABLE') throw new Error('unpriced');
    for (const line of result.cost.lines) {
      for (const ref of line.priceRefs) {
        const segment = renderPrice(ref);
        expect(renderedAnswerSchema.shape.segments.parse([segment])).toHaveLength(1);
        expect(segment).toMatchObject({ sourceUrl: ref.sourceUrl, retrievedAt: ref.retrievedAt });
      }
    }
  });
});
