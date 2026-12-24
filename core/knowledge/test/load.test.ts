import { describe, expect, it } from 'vitest';
import { DIMENSION_SET_IDS, swapDimensions } from '../src/dimensions.js';
import { AI_DRAFT_AUTHOR, loadKnowledge, type RawKnowledge } from '../src/load.js';

// KNW-01 · loader rejection fixtures, one per bundle validation rule (module 10 §2.4, acceptance criterion 3).

const fact = (factId: string, cardId: string, extra: Record<string, unknown> = {}) => ({
  factId,
  cardId,
  subject: 'Subject',
  variants: 'all',
  conditions: [],
  dimension: 'reliability',
  statement: 'One claim in the team’s own words.',
  sourceUrl: 'https://docs.aws.amazon.com/guide/page.html#section',
  sourceTitle: 'Official page',
  retrievedAt: '2026-12-23',
  ...extra,
});

const signed = { author: 'E3', reviewer: 'E2', version: '1.0.0', lastChecked: '2026-12-23' };

function minimal(): RawKnowledge {
  return {
    bundle: {
      version: 'kn-2026-12-23',
      sourceDomains: ['docs.aws.amazon.com', 'aws.amazon.com', 'learn.microsoft.com'],
    },
    traits: [{ id: 'payments', definition: 'Takes money.', hints: [] }],
    rules: [
      {
        ruleId: 'TR-04',
        when: ['payments'],
        level: 'MUST',
        then: 'Idempotency keys',
        predicateId: 'payment_integrity',
        patternIds: ['idempotency-keys'],
        factIds: ['idem-one'],
      },
    ],
    capabilities: [
      {
        id: 'payments.checkout',
        label: 'Checkout',
        predicateId: 'payment_checkout',
        description: 'Pays.',
        ruleIds: ['TR-04'],
        patternIds: ['idempotency-keys'],
      },
    ],
    profiles: [],
    checklist: [],
    judgement: [],
    dimensionSets: DIMENSION_SET_IDS.map((comparison) => ({
      comparison,
      dimensions: [...swapDimensions(comparison as 'common')],
    })),
    referenceSystems: [],
    cards: [
      {
        cardId: 'nosql',
        kind: 'component',
        family: 'nosql',
        variants: ['nosql.dynamodb'],
        title: 'NoSQL database (DynamoDB)',
        aliases: ['dynamodb', 'key-value store'],
        profile: 'A managed key-value store.',
        facts: [fact('ddb-one', 'nosql'), fact('ddb-two', 'nosql'), fact('ddb-three', 'nosql')],
        ...signed,
      },
      {
        cardId: 'idempotency-keys',
        kind: 'pattern',
        title: 'Idempotency keys',
        aliases: ['safe retries'],
        problem: 'Clients retry.',
        triggers: { traits: ['payments'] },
        fragmentDsl:
          'N caller   worker.fargate\nN provider external.payment\nE caller->provider sync w',
        engineEffect: 'No capacity change.',
        companions: [],
        tradeOffs: ['Keys must be kept.'],
        antiPatterns: ['Comparing parameters.'],
        facts: [fact('idem-one', 'idempotency-keys')],
        defaults: { policies: { caller: { idempotent: true } } },
        requiredInputs: [],
        requiredFactIds: ['ddb-one'],
        bookRefs: [{ volume: 2, chapter: 11 }],
        ...signed,
      },
    ],
  };
}

type Card = Record<string, unknown> & { facts: Record<string, unknown>[] };
const edit = (fn: (raw: RawKnowledge & { cards: Card[] }) => void): RawKnowledge => {
  const raw = structuredClone(minimal()) as RawKnowledge & { cards: Card[] };
  fn(raw);
  return raw;
};
const issuesOf = (raw: RawKnowledge) => {
  const loaded = loadKnowledge(raw);
  return loaded.ok ? [] : loaded.issues.join('\n');
};

describe('the knowledge loader (KNW-FR-01, KNW-FR-02)', () => {
  it('loads a valid bundle with a stable digest that ignores the order of the files', () => {
    const a = loadKnowledge(minimal());
    const reversed = edit((raw) => raw.cards.reverse());
    const b = loadKnowledge(reversed);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.knowledge.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(b.knowledge.digest).toBe(a.knowledge.digest);
    expect(a.knowledge.cards.map((c) => c.cardId)).toEqual(['idempotency-keys', 'nosql']);
  });

  it('acceptance 3 · a fact without a reviewer never ships: its card is excluded and reported as a gap', () => {
    const loaded = loadKnowledge(edit((raw) => void (raw.cards[0]!.reviewer = '')));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.knowledge.cards.map((c) => c.cardId)).toEqual(['idempotency-keys']);
    expect(loaded.excluded).toEqual([{ cardId: 'nosql', reason: 'awaiting a second reviewer' }]);
    expect(loaded.authored.map((c) => c.cardId)).toContain('nosql');
  });

  it('an AI draft is excluded until a person authors it, and may not be signed before that (D-27)', () => {
    const draft = loadKnowledge(
      edit((raw) => Object.assign(raw.cards[0]!, { author: AI_DRAFT_AUTHOR, reviewer: '' })),
    );
    expect(draft.ok && draft.excluded[0]?.reason).toMatch(/AI draft/);
    expect(
      issuesOf(edit((raw) => Object.assign(raw.cards[0]!, { author: AI_DRAFT_AUTHOR }))),
    ).toMatch(/needs a person as its author/);
  });

  it('rejects a reviewer who is the author', () => {
    expect(issuesOf(edit((raw) => void (raw.cards[0]!.reviewer = 'E3')))).toMatch(
      /must not be the author/,
    );
  });

  it('acceptance 3 · rejects a source that is not on an allow-listed domain, or not https', () => {
    expect(
      issuesOf(edit((raw) => void (raw.cards[0]!.facts[0]!.sourceUrl = 'https://example.com/a#b'))),
    ).toMatch(/not on an allow-listed domain/);
    expect(
      issuesOf(
        edit((raw) => void (raw.cards[0]!.facts[0]!.sourceUrl = 'http://docs.aws.amazon.com/a#b')),
      ),
    ).toMatch(/sourceUrl/);
  });

  it('errata 2026-12-24 · accepts a secondary source on a pattern card only', () => {
    const withSecondary = (cardIndex: number) =>
      edit((raw) => {
        (raw.bundle as { secondaryDomains?: string[] }).secondaryDomains = ['algomaster.io'];
        raw.cards[cardIndex]!.facts[0]!.sourceUrl = 'https://algomaster.io/learn/topic#section';
      });
    expect(issuesOf(withSecondary(1))).toEqual([]);
    expect(issuesOf(withSecondary(0))).toMatch(/may back pattern-card facts only/);
  });

  it('acceptance 3 · rejects bookRefs on a component card', () => {
    expect(
      issuesOf(edit((raw) => void (raw.cards[0]!.bookRefs = [{ volume: 1, chapter: 1 }]))),
    ).toMatch(/bookRefs/);
  });

  it('acceptance 3 · rejects unresolved links', () => {
    expect(
      issuesOf(
        edit((raw) => void ((raw.rules as { patternIds: string[] }[])[0]!.patternIds = ['nope'])),
      ),
    ).toMatch(/rule TR-04: pattern nope does not resolve/);
    expect(
      issuesOf(edit((raw) => void ((raw.rules as { factIds: string[] }[])[0]!.factIds = ['nope']))),
    ).toMatch(/rule TR-04: fact nope does not resolve/);
    expect(
      issuesOf(
        edit((raw) => void ((raw.capabilities as { ruleIds: string[] }[])[0]!.ruleIds = ['TR-99'])),
      ),
    ).toMatch(/capability payments.checkout: rule TR-99 does not resolve/);
    // requiredFactIds must name component-card facts, not pattern facts.
    expect(issuesOf(edit((raw) => void (raw.cards[1]!.requiredFactIds = ['idem-one'])))).toMatch(
      /not a component-card fact/,
    );
  });

  it('acceptance 3 · rejects a capability without a pattern', () => {
    expect(
      issuesOf(
        edit((raw) => void ((raw.capabilities as { patternIds: string[] }[])[0]!.patternIds = [])),
      ),
    ).toMatch(/capabilities\/0\/patternIds/);
  });

  it('only an engine-checked rule (TR-10) may have no pattern', () => {
    const rule = (raw: RawKnowledge) =>
      (raw.rules as { ruleId: string; patternIds: string[] }[])[0]!;
    expect(issuesOf(edit((raw) => void (rule(raw).patternIds = [])))).toMatch(
      /only an engine-checked rule/,
    );
    expect(
      issuesOf(
        edit((raw) => {
          Object.assign(rule(raw), { ruleId: 'TR-10', patternIds: [] });
          (raw.capabilities as { ruleIds: string[] }[])[0]!.ruleIds = ['TR-10'];
        }),
      ),
    ).toEqual([]);
  });

  it('rejects a fact ID used twice in the bundle', () => {
    expect(issuesOf(edit((raw) => void (raw.cards[1]!.facts[0]!.factId = 'ddb-one')))).toMatch(
      /fact ID ddb-one is not unique/,
    );
  });

  it('rejects an alias that is another card’s ID, a repeated alias and more than eight aliases', () => {
    expect(issuesOf(edit((raw) => void (raw.cards[0]!.aliases = ['idempotency-keys'])))).toMatch(
      /is another card's ID/,
    );
    expect(issuesOf(edit((raw) => void (raw.cards[0]!.aliases = ['a', 'a'])))).toMatch(
      /is repeated/,
    );
    expect(
      issuesOf(
        edit((raw) => void (raw.cards[0]!.aliases = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])),
      ),
    ).toMatch(/aliases/);
    expect(issuesOf(edit((raw) => void (raw.cards[0]!.aliases = ['DynamoDB'])))).toMatch(
      /lowercase/,
    );
  });

  it('acceptance 3 · warns on a source without a section anchor', () => {
    const loaded = loadKnowledge(
      edit(
        (raw) =>
          void (raw.cards[0]!.facts[0]!.sourceUrl = 'https://docs.aws.amazon.com/guide/page.html'),
      ),
    );
    expect(loaded.ok && loaded.warnings).toEqual([
      'card nosql fact ddb-one: source has no section anchor; the reviewer confirms the page has none',
    ]);
  });

  it('rejects an unknown dimension and a fact scoped to another family’s variant', () => {
    expect(issuesOf(edit((raw) => void (raw.cards[0]!.facts[0]!.dimension = 'vibes')))).toMatch(
      /unknown dimension "vibes"/,
    );
    expect(
      issuesOf(edit((raw) => void (raw.cards[0]!.facts[0]!.variants = ['rdbms.postgres']))),
    ).toMatch(/variant rdbms.postgres is not in the nosql family/);
  });

  it('rejects pattern defaults outside the fragment and inputs missing from requiredInputs', () => {
    expect(
      issuesOf(
        edit(
          (raw) => void (raw.cards[1]!.defaults = { policies: { worker: { idempotent: true } } }),
        ),
      ),
    ).toMatch(/defaults.policies\["worker"\] is not a role of the fragment/);
    expect(
      issuesOf(
        edit(
          (raw) =>
            void (raw.cards[1]!.defaults = {
              sinks: { provider: { rateLimitRps: { input: 'rateLimitRps' } } },
            }),
        ),
      ),
    ).toMatch(/requiredInputs does not list it/);
  });

  it('rejects a bundle that lacks one of the eight A§10.4.5 dimension sets', () => {
    expect(
      issuesOf(edit((raw) => void (raw.dimensionSets = (raw.dimensionSets as unknown[]).slice(1)))),
    ).toMatch(/dimension set relational_nosql is missing/);
  });
});
