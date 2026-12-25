import type {
  ArchitectureDoc,
  CatalogBundle,
  Fact,
  FactBinding,
  Knowledge,
} from '@systemcraft/domain';
import { namesOf } from '../proposal/palette.js';

/** What one option actually runs: each node's names with its settings, the catalog defaults filled in. */
type Deployed = { names: string[]; family: string; settings: Readonly<Record<string, unknown>> };

const deployed = (
  doc: Pick<ArchitectureDoc, 'nodes'>,
  catalog: Pick<CatalogBundle, 'variants'>,
): Deployed[] =>
  doc.nodes.map((node) => ({
    names: namesOf(node),
    family: node.type,
    settings: {
      ...catalog.variants.find((v) => v.id === node.variant)?.defaults,
      ...node.config,
    },
  }));

/** `deployment=multiAzInstance` holds on a node whose setting has that value. */
const holds = (condition: string, settings: Deployed['settings']): boolean => {
  const at = condition.indexOf('=');
  const value = settings[condition.slice(0, at)];
  return value !== undefined && String(value) === condition.slice(at + 1);
};

/**
 * G7's bindings (module 11 §2.8): a fact is bound to an option when one of the option's nodes is a variant the fact
 * covers and meets every one of its conditions. A pattern fact covering `all` variants, without conditions, holds for
 * any design. A fact bound to any option is also bound to the question as a whole, for notes.
 */
export function bindFacts(
  facts: readonly Fact[],
  options: readonly { optionId: string; doc: Pick<ArchitectureDoc, 'nodes'> }[],
  catalog: Pick<CatalogBundle, 'variants'>,
  cards: Knowledge['cards'],
): FactBinding[] {
  const families = new Map(
    cards.flatMap((c) => (c.kind === 'component' ? [[c.cardId, c.family]] : [])),
  );
  const applies = (fact: Fact, nodes: readonly Deployed[]): boolean => {
    const family = families.get(fact.cardId);
    if (fact.variants === 'all' && family === undefined && fact.conditions.length === 0)
      return true;
    return nodes.some(
      (node) =>
        (fact.variants === 'all'
          ? family === undefined || node.family === family
          : node.names.some((name) => fact.variants.includes(name))) &&
        fact.conditions.every((c) => holds(c, node.settings)),
    );
  };
  const nodesOf = options.map(({ optionId, doc }) => ({ optionId, nodes: deployed(doc, catalog) }));
  return facts.flatMap((fact) => {
    const { factId, dimension, variants, conditions } = fact;
    const matching = nodesOf.filter(({ nodes }) => applies(fact, nodes)).map((o) => o.optionId);
    return (matching.length > 0 ? [null, ...matching] : []).map((optionId) => ({
      factId,
      optionId,
      dimension,
      variants,
      conditions,
    }));
  });
}

/** A concept question asks about the cards themselves, not a design: every selected fact supports its notes. */
export const bindConceptFacts = (facts: readonly Fact[]): FactBinding[] =>
  facts.map(({ factId, dimension, variants, conditions }) => ({
    factId,
    optionId: null,
    dimension,
    variants,
    conditions,
  }));

/** Variants that only one of two designs runs: what an explanation of the change has to be about. */
export function changedVariants(docs: readonly Pick<ArchitectureDoc, 'nodes'>[]): string[] {
  const [a, b] = docs.map((doc) => new Set(doc.nodes.map((n) => n.variant)));
  if (!a || !b) return [];
  return [...[...a].filter((v) => !b.has(v)), ...[...b].filter((v) => !a.has(v))];
}
