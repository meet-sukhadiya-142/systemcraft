import {
  type CatalogBundle,
  type Constraints,
  type Knowledge,
  type KnowledgeContext,
  type PolicyContext,
  type RequirementSpec,
  STAND_INS,
  standsForSchema,
  type Workload,
} from '@systemcraft/domain';
import { allowedValues, settingsOf } from '../proposal/map.js';
import { paletteOf } from '../proposal/palette.js';

/** The builder shows at most two of the ranked examples (module 10 §1.5). */
const EXAMPLES = 2;

/** Facts supplied for each variant the model may pick, in the order the card's authors put them. */
const VARIANT_FACTS = 2;

const delivered = (catalog: Pick<CatalogBundle, 'variants'>) =>
  paletteOf(catalog).filter((v) => v.priority === 'P0' || v.priority === 'P0-lite');

/**
 * Retrieval follows rules and patterns, so it may return nothing about a plain component such as a load balancer. The
 * model has to cite evidence for every component it picks, so each variant's first facts are always supplied too: its
 * family card's, or, for a family without a card, the pattern facts that name it. Patterns a rule or capability points to
 * come first: a card that only uses the component in passing says little about it.
 */
export function withComponentFacts(
  retrieved: KnowledgeContext,
  { cards: all, rules, capabilities }: Pick<Knowledge, 'cards' | 'rules' | 'capabilities'>,
  catalog: Pick<CatalogBundle, 'variants'>,
): KnowledgeContext {
  const linked = new Set([...rules, ...capabilities].flatMap((x) => x.patternIds));
  const cards = [...all].sort(
    (a, b) => Number(linked.has(b.cardId)) - Number(linked.has(a.cardId)),
  );
  const facts = new Map(retrieved.facts.map((f) => [f.factId, f]));
  for (const { id, family } of delivered(catalog)) {
    const own = cards.find((c) => c.kind === 'component' && c.family === family);
    const about = own
      ? own.facts.filter((f) => f.variants === 'all' || f.variants.includes(id))
      : cards.flatMap((c) =>
          c.facts.filter(
            (f) =>
              (f.variants !== 'all' && f.variants.includes(id)) ||
              (f.variants === 'all' &&
                c.kind === 'pattern' &&
                new RegExp(`\\s${id.replace('.', '\\.')}\\b`).test(c.fragmentDsl)),
          ),
        );
    for (const fact of about.slice(0, VARIANT_FACTS)) facts.set(fact.factId, fact);
  }
  const chosen = [...facts.values()].sort((a, b) => (a.factId < b.factId ? -1 : 1));
  return {
    ...retrieved,
    facts: chosen,
    manifest: { ...retrieved.manifest, factIds: chosen.map((f) => f.factId) },
  };
}

/** A reference design with its stand-ins under the names a proposal uses for them. */
const named = (dsl: string): string =>
  dsl
    .replace(
      /^(N\s+\S+\s+)\S+.*\bstandsFor=(\w+).*$/gm,
      (line, start: string, standsFor: string) => {
        const known = standsForSchema.safeParse(standsFor);
        return known.success ? `${start}${STAND_INS[known.data].as}` : line;
      },
    )
    .replace(/^(N\s+\S+\s+)pubsub\.sns\s.*\bemailSubscribers=.*$/gm, '$1email.ses');

/** What the `topology` prompt sees, and nothing else (§2.4). */
export const topologyData = (
  /** What the system is, as the extraction read it; without it a requirement with no listed capability says nothing. */
  requirement: Pick<RequirementSpec, 'summary' | 'unmapped'>,
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: { workload: Workload; constraints: Constraints },
  catalog: Pick<CatalogBundle, 'variants' | 'edgeRules'>,
) => ({
  requirement: requirement.summary,
  alsoAskedFor: requirement.unmapped,
  capabilities: policy.capabilities.map(({ id, level }) => ({ id, level })),
  traits: policy.traits,
  workload: inputs.workload,
  constraints: inputs.constraints,
  rules: retrieved.rules.map(({ ruleId, level, then, patternIds }) => ({
    ruleId,
    level,
    then,
    patternIds,
  })),
  patterns: retrieved.patterns.map((p) => ({
    id: p.cardId,
    title: p.title,
    problem: p.problem,
    fragment: p.fragmentDsl,
    defaults: p.defaults,
    requiredInputs: p.requiredInputs,
  })),
  facts: retrieved.facts.map(({ factId, statement, variants }) => ({
    id: factId,
    statement,
    variants,
  })),
  components: delivered(catalog).map((v) => ({
    type: v.family,
    variant: v.id,
    label: v.label,
    role: v.role,
    qualitative: Object.fromEntries(
      Object.keys(settingsOf(v)).flatMap((setting) => {
        const allowed = allowedValues(v, setting);
        return allowed === null ? [] : [[setting, allowed]];
      }),
    ),
  })),
  connections: catalog.edgeRules.map(({ from, to, modes, fromVariants, toVariants }) => ({
    from,
    to,
    modes,
    ...(fromVariants === undefined ? {} : { fromVariants }),
    ...(toVariants === undefined ? {} : { toVariants }),
  })),
  examples: retrieved.examples
    .slice(0, EXAMPLES)
    .map(({ id, title, dsl }) => ({ id, title, dsl: named(dsl) })),
});
