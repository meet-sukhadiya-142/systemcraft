import type { Knowledge, RetrievalRequest } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { loadKnowledge } from '../src/load.js';
import { conceptCatalog, retrieve } from '../src/retrieve.js';
import { rawFromDisk } from './disk.js';
import { reviewed, unsigned } from './helpers.js';

// KNW-01 · retrieval over the real bundle (A§10.4.2): acceptance criteria 1 and 2 and the T-22 controls. Cards are
// signed by a test reviewer here so the true links are exercised, and unsigned for the review-gate cases, so these
// tests hold whatever the review state of the committed cards.

const load = (raw = reviewed(rawFromDisk())): Knowledge => {
  const loaded = loadKnowledge(raw);
  if (!loaded.ok) throw new Error(loaded.issues.join('\n'));
  return loaded.knowledge;
};
const k = load();

const request = (patch: Partial<RetrievalRequest>): RetrievalRequest => ({
  task: 'topology',
  traits: [],
  capabilities: [],
  domain: 'generic',
  scaleBand: 'M',
  variants: [],
  dimensions: [],
  cardIds: [],
  ...patch,
});

const B3_TRAITS = [
  'flash_sale',
  'bursty_traffic',
  'payments',
  'inventory_contention',
  'hot_keys',
  'third_party_dependency',
  'notifications',
  'high_availability',
  'idempotency_required',
];

describe('acceptance 1 · B.3 traits on an empty canvas', () => {
  const ctx = retrieve(request({ traits: B3_TRAITS, domain: 'flash_sale', scaleBand: 'L' }), k);

  it('returns the MUST rules TR-02, TR-04, TR-05, TR-07, TR-14 and the SHOULD rules TR-03, TR-06, TR-20', () => {
    const by = (level: string) => ctx.rules.filter((r) => r.level === level).map((r) => r.ruleId);
    expect(by('MUST')).toEqual(['TR-02', 'TR-04', 'TR-05', 'TR-07', 'TR-14']);
    expect(by('SHOULD')).toEqual(['TR-03', 'TR-06', 'TR-20']);
    expect(by('MUST_NOT')).toEqual([]);
  });

  it('brings each rule’s patterns and facts, and records the filter reasons in the manifest', () => {
    const patterns = new Set(ctx.patterns.map((p) => p.cardId));
    for (const rule of ctx.rules)
      for (const id of rule.patternIds) expect(patterns, `${rule.ruleId} → ${id}`).toContain(id);
    for (const rule of ctx.rules) {
      expect(
        rule.factIds.some((id) => ctx.manifest.factIds.includes(id)),
        rule.ruleId,
      ).toBe(true);
    }
    expect(ctx.manifest.gaps).toEqual([]);
    expect(ctx.manifest.filtered.length).toBeGreaterThan(0);
    expect(ctx.manifest.filtered.every((f) => f.reason === 'variant out of scope')).toBe(true);
    expect(ctx.manifest.knowledgeDigest).toBe(k.digest);
  });

  it('ranks B.3 first among at most three examples, with its score recorded', () => {
    expect(ctx.manifest.exampleIds[0]).toBe('B3');
    expect(ctx.examples.length).toBeLessThanOrEqual(3);
    expect(ctx.manifest.scores['B3']).toBeCloseTo(1, 10);
  });
});

describe('acceptance 2 · the T-22 controls', () => {
  it('absent component: a DynamoDB concept question on a PostgreSQL canvas returns the DynamoDB facts', () => {
    const ctx = retrieve(
      request({ task: 'advisor_answer', variants: ['rdbms.postgres'], cardIds: ['nosql'] }),
      k,
    );
    expect(ctx.facts.length).toBeGreaterThan(0);
    expect(ctx.facts.every((f) => f.cardId === 'nosql')).toBe(true);
    expect(ctx.manifest.factIds).toContain('nosql-conditional-update');
    expect(ctx.rules).toEqual([]);
  });

  it('empty canvas, no requirement: nothing is retrieved and nothing is invented', () => {
    const ctx = retrieve(request({}), k);
    expect(ctx.facts).toEqual([]);
    expect(ctx.rules).toEqual([]);
    expect(ctx.manifest.gaps).toEqual([]);
  });

  it('wrong deployment mode: a mode-scoped fact keeps its condition, shown rather than tested', () => {
    const ctx = retrieve(
      request({ traits: ['high_availability'], variants: ['rdbms.postgres'] }),
      k,
    );
    const standby = ctx.facts.find((f) => f.factId === 'rds-multi-az-standby');
    expect(standby?.conditions).toEqual(['deployment=multiAzInstance']);
  });

  it('an unknown card in a concept question is a gap, never filled from memory', () => {
    const ctx = retrieve(request({ cardIds: ['no-such-card'] }), k);
    expect(ctx.facts).toEqual([]);
    expect(ctx.manifest.gaps).toEqual(['card:no-such-card is not an approved card']);
  });
});

describe('links and scopes', () => {
  it('a MUST NOT rule excludes its patterns (B.4: TR-18 excludes queue-based load levelling)', () => {
    const ctx = retrieve(
      request({ traits: ['requires_sync_confirmation', 'third_party_dependency'] }),
      k,
    );
    expect(ctx.rules.map((r) => r.ruleId)).toEqual(['TR-05', 'TR-06', 'TR-18']);
    expect(ctx.patterns.map((p) => p.cardId)).not.toContain('queue-load-levelling');
    expect(ctx.manifest.filtered).toContainEqual({
      id: 'queue-load-levelling',
      reason: 'excluded by a MUST_NOT rule',
    });
  });

  it('a confirmed capability brings its rules and patterns even without the trait', () => {
    const ctx = retrieve(request({ capabilities: ['jobs.scheduled'] }), k);
    expect(ctx.rules.map((r) => r.ruleId)).toEqual(['TR-08']);
    expect(ctx.patterns.map((p) => p.cardId)).toEqual(['scheduler-worker']);
  });

  it('a comparison retrieves each option’s facts for the requested dimensions (G8)', () => {
    const ctx = retrieve(
      request({
        task: 'report',
        variants: ['rdbms.postgres', 'nosql.dynamodb'],
        dimensions: ['consistency', 'migrationEffort'],
      }),
      k,
    );
    const cards = new Set(ctx.facts.map((f) => f.cardId));
    expect([...cards].sort()).toEqual(['nosql', 'rdbms']);
    expect(ctx.facts.every((f) => ['consistency', 'migrationEffort'].includes(f.dimension))).toBe(
      true,
    );
  });

  it('unreviewed cards are never retrieved: every pattern and fact is reported as a gap', () => {
    const unreviewed = load(unsigned(rawFromDisk()));
    expect(unreviewed.cards).toEqual([]);
    const ctx = retrieve(request({ traits: B3_TRAITS }), unreviewed);
    expect(ctx.facts).toEqual([]);
    expect(ctx.manifest.gaps).toContain('pattern:idempotency-keys (for TR-04) is not approved');
    expect(ctx.manifest.gaps).toContain('rule:TR-04 has no applicable pattern or fact');
  });
});

describe('conceptCatalog (KNW-FR-06)', () => {
  it('lists every approved card once, sorted by ID, with title and aliases', () => {
    const catalog = conceptCatalog(k);
    const ids = catalog.map((c) => c.cardId);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(k.cards.length);
    expect(catalog.find((c) => c.cardId === 'nosql')).toMatchObject({ kind: 'component' });
    expect(conceptCatalog(load(unsigned(rawFromDisk())))).toEqual([]);
  });
});
