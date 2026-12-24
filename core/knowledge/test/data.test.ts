import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RUBRIC_DIMENSIONS, type ComponentCard, type KnowledgeCard } from '@systemcraft/domain';
import { RUBRIC_VARIANTS, SWAP_COVERAGE, swapDimensions } from '../src/dimensions.js';
import { loadKnowledge } from '../src/load.js';
import { PREDICATES } from '../src/predicates/index.js';
import { defaultRawKnowledge, SAMPLE_REQUIREMENTS } from '../src/raw.js';
import { listJson, rawFromDisk } from './disk.js';
import { bundles } from './helpers.js';

// Knowledge CI checks (module 10 §2.10, A§10.4.3 rule 5, CONTRACTS §10 check 8): provenance and links via the loader,
// coverage of traits, capabilities and P0 palette families, the swap-dimension facts of acceptance criterion 4, the
// GD-9 rubrics, the predicate registry, and the reference systems against the seeded documents.

const loaded = loadKnowledge(rawFromDisk());
if (!loaded.ok)
  throw new Error(`the committed knowledge does not load:\n${loaded.issues.join('\n')}`);
const { knowledge, authored } = loaded;
const components = authored.filter((c): c is ComponentCard => c.kind === 'component');
const facts = authored.flatMap((c) => c.facts);
const covers = (variants: 'all' | string[], v: string) =>
  variants === 'all' || variants.includes(v);

describe('knowledge CI checks', () => {
  it('the committed bundle loads with every rule of §2.4', () => {
    expect(loaded.ok).toBe(true);
    expect(authored.length).toBeGreaterThanOrEqual(15 + 18);
  });

  it('src/raw.ts bundles exactly the data files on disk', () => {
    const disk = rawFromDisk();
    const bundled = defaultRawKnowledge();
    const ids = (cards: readonly unknown[]) => cards.map((c) => (c as KnowledgeCard).cardId).sort();
    expect(ids(bundled.cards)).toEqual(ids(disk.cards));
    expect(bundled.referenceSystems).toHaveLength(
      listJson(new URL('../data/reference/', import.meta.url)).length,
    );
    expect(loadKnowledge(bundled)).toEqual(loaded);
  });

  it('every trait has a rule or a pattern', () => {
    const used = new Set([
      ...knowledge.rules.flatMap((r) => r.when),
      ...authored.flatMap((c) => (c.kind === 'pattern' ? (c.triggers.traits ?? []) : [])),
    ]);
    expect(knowledge.traits.map((t) => t.id).filter((t) => !used.has(t))).toEqual([]);
    expect(knowledge.traits).toHaveLength(33);
  });

  it('every capability has a pattern and every rule and capability predicate is registered', () => {
    for (const c of knowledge.capabilities) {
      expect(c.patternIds.length, c.id).toBeGreaterThan(0);
      expect(Object.keys(PREDICATES), c.id).toContain(c.predicateId);
    }
    for (const r of knowledge.rules)
      expect(Object.keys(PREDICATES), r.ruleId).toContain(r.predicateId);
    expect(knowledge.rules.map((r) => r.ruleId)).toEqual(
      Array.from({ length: 20 }, (_, i) => `TR-${String(i + 1).padStart(2, '0')}`),
    );
    expect(knowledge.checklist).toHaveLength(31);
    expect(knowledge.judgement.map((j) => j.id)).toEqual([
      'J1',
      'J2',
      'J3',
      'J4',
      'J5',
      'J6',
      'J7',
      'J8',
    ]);
    expect(knowledge.profiles.map((p) => p.domain).sort()).toEqual([
      'data_pipeline',
      'flash_sale',
      'generic',
      'marketplace',
      'saas',
    ]);
  });

  it('every P0 palette variant is covered by its family card (the CAT-01 selectable check)', () => {
    const p0 = bundles.catalog.variants.filter((v) => v.priority === 'P0');
    for (const v of p0) {
      const card = components.find((c) => c.cardId === v.cardId);
      expect(card, `${v.id} needs the ${v.cardId} family card`).toBeDefined();
      expect(card!.variants, v.id).toContain(v.id);
      expect(
        facts.filter((f) => f.cardId === card!.cardId && covers(f.variants, v.id)).length,
        v.id,
      ).toBeGreaterThanOrEqual(3);
    }
    for (const card of components) {
      expect(card.variants.sort()).toEqual(
        bundles.catalog.variants
          .filter((v) => v.cardId === card.cardId)
          .map((v) => v.id)
          .sort(),
      );
    }
  });

  it('acceptance 4 · every swap dimension of A§10.4.5 has a fact for each GD-9 variant', () => {
    const missing: string[] = [];
    for (const { comparison, variants } of SWAP_COVERAGE) {
      for (const dimension of swapDimensions(comparison)) {
        for (const v of variants) {
          const family = v.split('.')[0]!;
          if (
            !facts.some(
              (f) => f.cardId === family && f.dimension === dimension && covers(f.variants, v),
            )
          ) {
            missing.push(`${comparison}.${dimension} for ${v}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('GD-9 · every swap-relevant variant has a full 1–5 rubric citing its own card’s facts', () => {
    for (const v of RUBRIC_VARIANTS) {
      const card = components.find((c) => c.cardId === v.split('.')[0]);
      const rubric = card?.rubric?.[v];
      expect(Object.keys(rubric ?? {}).sort(), v).toEqual([...RUBRIC_DIMENSIONS].sort());
      for (const [dimension, score] of Object.entries(rubric ?? {})) {
        expect(score?.factIds.length, `${v}.${dimension}`).toBeGreaterThan(0);
      }
    }
  });

  it('reference systems match the seeded documents node for node and edge for edge', () => {
    for (const ref of knowledge.referenceSystems) {
      const doc = JSON.parse(
        readFileSync(
          new URL(
            `../../domain/fixtures/api/architecture-doc.${ref.id.toLowerCase()}.json`,
            import.meta.url,
          ),
          'utf8',
        ),
      ) as {
        nodes: { id: string; variant: string }[];
        edges: { source: string; target: string; mode: string }[];
      };
      const statements = ref.dsl
        .split(/\n|\|/)
        .map((s) => s.replace(/#.*$/, '').trim())
        .filter(Boolean);
      const nodes = statements
        .filter((s) => s.startsWith('N '))
        .map((s) => s.split(/\s+/).slice(1, 3));
      const edges = statements
        .filter((s) => s.startsWith('E '))
        .map((s) => {
          const [, route, mode] = s.split(/\s+/);
          const [source, target] = route!.split('->');
          return `${source}->${target} ${mode}`;
        });
      expect(nodes.map(([id, variant]) => `${id} ${variant}`).sort(), ref.id).toEqual(
        doc.nodes.map((n) => `${n.id} ${n.variant}`).sort(),
      );
      expect(edges.sort(), ref.id).toEqual(
        doc.edges.map((e) => `${e.source}->${e.target} ${e.mode}`).sort(),
      );
    }
  });

  it('sample requirements name only bundle capabilities and the Appendix B traits of their reference', () => {
    const capabilities = new Set(knowledge.capabilities.map((c) => c.id));
    for (const [id, sample] of Object.entries(SAMPLE_REQUIREMENTS)) {
      for (const c of sample.spec.capabilities)
        expect(capabilities, `${id}: ${c.id}`).toContain(c.id);
      const ref = knowledge.referenceSystems.find((r) => r.id === id);
      expect(sample.traits, id).toEqual(ref?.traits);
      expect(sample.spec.domain, id).toBe(ref?.domain);
    }
    expect(Object.keys(SAMPLE_REQUIREMENTS).sort()).toEqual(['B3', 'B4', 'B5', 'B6']);
  });
});
