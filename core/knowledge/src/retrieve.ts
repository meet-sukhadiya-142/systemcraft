import type {
  ConceptCatalogEntry,
  Fact,
  Knowledge,
  KnowledgeContext,
  KnowledgeSubset,
  PatternCard,
  ReferenceSystem,
  RetrievalRequest,
  TraitRule,
} from '@systemcraft/domain';
import { fragmentVariants } from './load.js';

// retrieve (A§10.4.2, module 10 §2.5): pure, no model memory and no embeddings. Every step is a lookup over the
// approved bundle following only its explicit links; the manifest records every filter reason and gap.

/** At most this many ranked examples are returned; the context builder uses at most two (module 10 §1.5). */
export const MAX_EXAMPLES = 3;
/** Reference ranking weights (module 10 §1.5), fixed so the T-22 labels stay valid. */
export const EXAMPLE_WEIGHTS = { traits: 0.6, domain: 0.3, scaleBand: 0.1 } as const;

const byKey =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

const applies = (fact: Fact, scope: ReadonlySet<string>) =>
  fact.variants === 'all' || fact.variants.some((v) => scope.has(v));

function jaccard(a: readonly string[], b: readonly string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  const union = new Set([...left, ...right]);
  if (union.size === 0) return 0;
  let both = 0;
  for (const t of left) if (right.has(t)) both += 1;
  return both / union.size;
}

function rankExamples(request: RetrievalRequest, refs: readonly ReferenceSystem[]) {
  return refs
    .map((ref) => {
      const overlap = ref.traits.some((t) => request.traits.includes(t));
      const domain = ref.domain === request.domain;
      const score =
        EXAMPLE_WEIGHTS.traits * jaccard(request.traits, ref.traits) +
        EXAMPLE_WEIGHTS.domain * (domain ? 1 : 0) +
        EXAMPLE_WEIGHTS.scaleBand * (ref.scaleBand === request.scaleBand ? 1 : 0);
      return { ref, score, eligible: overlap || domain };
    })
    .filter((r) => r.eligible)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.ref.id < b.ref.id ? -1 : 1))
    .slice(0, MAX_EXAMPLES);
}

export function retrieve(request: RetrievalRequest, k: Knowledge): KnowledgeContext {
  const cards = new Map(k.cards.map((c) => [c.cardId, c]));
  const facts = new Map(k.cards.flatMap((c) => c.facts.map((f) => [f.factId, f] as const)));
  const included = new Map<string, Fact>();
  const patterns = new Map<string, PatternCard>();
  const filtered = new Map<string, string>();
  const gaps = new Set<string>();
  let rules: TraitRule[] = [];

  if (request.cardIds.length > 0) {
    // A concept question: exactly the selected cards' facts; their conditions are shown, not tested against the
    // graph, so a DynamoDB question on a PostgreSQL canvas still gets the DynamoDB facts.
    for (const id of request.cardIds) {
      const card = cards.get(id);
      if (!card) {
        gaps.add(`card:${id} is not an approved card`);
        continue;
      }
      if (card.kind === 'pattern') patterns.set(card.cardId, card);
      for (const f of card.facts) included.set(f.factId, f);
    }
  } else {
    const active = new Set(request.traits);
    const confirmed = k.capabilities.filter((c) => request.capabilities.includes(c.id));
    const viaCapability = new Set(confirmed.flatMap((c) => c.ruleIds));
    rules = k.rules
      .filter((r) => r.when.every((t) => active.has(t)) || viaCapability.has(r.ruleId))
      .sort(byKey((r) => r.ruleId));
    const excludedPatterns = new Set(
      rules.filter((r) => r.level === 'MUST_NOT').flatMap((r) => r.patternIds),
    );
    const wanted = [
      ...rules
        .filter((r) => r.level !== 'MUST_NOT')
        .flatMap((r) => r.patternIds.map((p) => [p, r.ruleId] as const)),
      ...confirmed.flatMap((c) => c.patternIds.map((p) => [p, c.id] as const)),
    ];
    for (const [patternId, from] of wanted) {
      if (excludedPatterns.has(patternId)) {
        filtered.set(patternId, 'excluded by a MUST_NOT rule');
        continue;
      }
      const card = cards.get(patternId);
      if (card?.kind === 'pattern') patterns.set(patternId, card);
      else gaps.add(`pattern:${patternId} (for ${from}) is not approved`);
    }

    const scope = new Set(
      request.variants.length > 0
        ? request.variants
        : [...patterns.values()].flatMap((p) => fragmentVariants(p.fragmentDsl)),
    );
    const factWanted = [
      ...rules.flatMap((r) => r.factIds),
      ...[...patterns.values()].flatMap((p) => [
        ...p.facts.map((f) => f.factId),
        ...p.requiredFactIds,
      ]),
    ];
    for (const id of factWanted) {
      const fact = facts.get(id);
      if (!fact) gaps.add(`fact:${id} is not approved`);
      else if (applies(fact, scope)) included.set(id, fact);
      else filtered.set(id, 'variant out of scope');
    }
    // Comparison context: each option's variants and the requested trade-off dimensions (G8).
    if (request.dimensions.length > 0) {
      for (const variant of request.variants) {
        const family = cards.get(variant.split('.')[0] ?? '');
        if (family?.kind !== 'component') {
          gaps.add(`card:${variant.split('.')[0] ?? variant} is not an approved card`);
          continue;
        }
        for (const f of family.facts) {
          if (request.dimensions.includes(f.dimension) && applies(f, new Set([variant])))
            included.set(f.factId, f);
        }
      }
    }
    for (const r of rules.filter((rule) => rule.level !== 'SHOULD')) {
      const pattern = r.level === 'MUST' && r.patternIds.some((p) => patterns.has(p));
      const fact = r.factIds.some((id) => included.has(id));
      if (!pattern && !fact) gaps.add(`rule:${r.ruleId} has no applicable pattern or fact`);
    }
  }

  const examples = rankExamples(request, k.referenceSystems);
  const factList = [...included.values()].sort(byKey((f) => f.factId));
  return {
    facts: factList,
    patterns: [...patterns.values()].sort(byKey((p) => p.cardId)),
    rules,
    examples: examples.map((e) => e.ref),
    manifest: {
      task: request.task,
      knowledgeDigest: k.digest,
      factIds: factList.map((f) => f.factId),
      exampleIds: examples.map((e) => e.ref.id),
      scores: Object.fromEntries(examples.map((e) => [e.ref.id, e.score])),
      filtered: [...filtered].map(([id, reason]) => ({ id, reason })).sort(byKey((f) => f.id)),
      gaps: [...gaps].sort(),
    },
  };
}

/** Every approved card once, sorted by ID: what the `advisor_plan` model chooses concept cards from. */
export function conceptCatalog(k: Knowledge): ConceptCatalogEntry[] {
  return k.cards
    .map((c) => ({ cardId: c.cardId, kind: c.kind, title: c.title, aliases: [...c.aliases] }))
    .sort(byKey((c) => c.cardId));
}

/** CONTRACTS §7: the part of the bundle the browser worker needs for policyFor, G4 and G5. */
export function knowledgeSubset(k: Knowledge): KnowledgeSubset {
  return {
    digest: k.digest,
    traits: k.traits,
    rules: k.rules,
    capabilities: k.capabilities,
    checklist: k.checklist,
  };
}
