import {
  capabilitySchema,
  checklistRuleSchema,
  type ComponentCard,
  dimensionSetSchema,
  domainProfileSchema,
  judgementItemSchema,
  type Knowledge,
  type KnowledgeCard,
  knowledgeCardSchema,
  type PatternCard,
  referenceSystemSchema,
  traitDefinitionSchema,
  traitRuleSchema,
} from '@systemcraft/domain';
import { z } from 'zod';
import { knowledgeDigest } from './digest.js';
import { DIMENSION_SET_IDS, FACT_DIMENSIONS } from './dimensions.js';

// load.ts (module 10 §2.4, A§10.4.3 rule 4): the knowledge bundle is rejected unless every ID is unique, every fact
// is sourced from an allow-listed domain (secondary domains on pattern cards only, errata 2026-12-24), every link resolves and every rule has a fact. Cards not yet
// reviewed by a second person are excluded and reported as gaps; they never ship (KNW-NFR-05).

/** The marker an AI-drafted card carries until a person checks every fact as its author (D-27, rule 7). */
export const AI_DRAFT_AUTHOR = 'ai-draft';

/** Rules satisfied by an engine check rather than a pattern (module 10 §2.4: only TR-10). */
const ENGINE_CHECKED_RULES = new Set(['TR-10']);

export interface RawKnowledge {
  /** `bundle.json`: the bundle version and the source-domain allow-list (build configuration). */
  bundle: unknown;
  traits: unknown;
  rules: unknown;
  capabilities: unknown;
  profiles: unknown;
  checklist: unknown;
  judgement: unknown;
  dimensionSets: unknown;
  referenceSystems: readonly unknown[];
  cards: readonly unknown[];
}

export interface ExcludedCard {
  cardId: string;
  reason: string;
}

export type KnowledgeLoad =
  | {
      ok: true;
      /** The approved bundle: only reviewed cards. */
      knowledge: Knowledge;
      /** Every structurally valid card, reviewed or not, for coverage reports and CI checks. */
      authored: readonly KnowledgeCard[];
      excluded: readonly ExcludedCard[];
      warnings: readonly string[];
    }
  | { ok: false; issues: readonly string[] };

const bundleConfigSchema = z.strictObject({
  version: z.string().regex(/^kn-\d{4}-\d{2}-\d{2}[a-z]?$/),
  sourceDomains: z.array(z.string().regex(/^[a-z0-9.-]+$/)).min(1),
  /** Secondary sources (errata 2026-12-24): allowed for pattern-card facts only, never component facts. */
  secondaryDomains: z.array(z.string().regex(/^[a-z0-9.-]+$/)).optional(),
});

const describe = (part: string, error: z.ZodError) =>
  error.issues.map((i) => `${part}${i.path.map((p) => `/${String(p)}`).join('')}: ${i.message}`);

function parse<T>(part: string, schema: z.ZodType<T>, value: unknown, issues: string[]): T | null {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  issues.push(...describe(part, parsed.error));
  return null;
}

const byKey =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

function duplicates(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  return [...new Set(ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false))))];
}

/** Roles and edges of a pattern fragment in the Appendix B DSL (`N role family.variant …`, `E a->b …`). */
export function fragmentShape(dsl: string): { roles: Set<string>; edges: Set<string> } {
  const roles = new Set<string>();
  const edges = new Set<string>();
  for (const statement of dsl.split(/\n|\|/).map((s) => s.trim())) {
    const node = /^N\s+([a-z][a-z0-9_-]*)\s+[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*/.exec(statement);
    if (node) roles.add(node[1]!);
    const edge = /^E\s+([a-z][a-z0-9_-]*)->([a-z][a-z0-9_-]*)\s/.exec(statement);
    if (edge) edges.add(`${edge[1]!}->${edge[2]!}`);
  }
  return { roles, edges };
}

/** The variants a fragment names, used as the variant scope of an empty canvas (A§10.4.2 step 4). */
export function fragmentVariants(dsl: string): string[] {
  const variants: string[] = [];
  for (const statement of dsl.split(/\n|\|/).map((s) => s.trim())) {
    const node = /^N\s+[a-z][a-z0-9_-]*\s+([a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*)/.exec(statement);
    if (node) variants.push(node[1]!);
  }
  return variants;
}

function hostOf(url: string): string | null {
  const match = /^https:\/\/([^/:?#]+)/.exec(url);
  return match ? match[1]!.toLowerCase() : null;
}

function checkCard(
  card: KnowledgeCard,
  ctx: {
    domains: ReadonlySet<string>;
    secondaryDomains: ReadonlySet<string>;
    cardIds: ReadonlySet<string>;
  },
  issues: string[],
  warnings: string[],
): void {
  const where = `card ${card.cardId}`;
  if (card.author.trim() === '') issues.push(`${where}: author is missing`);
  if (card.reviewer !== '') {
    if (card.reviewer === card.author) issues.push(`${where}: the reviewer must not be the author`);
    if (card.author === AI_DRAFT_AUTHOR) {
      issues.push(
        `${where}: an AI draft needs a person as its author before it is reviewed (D-27)`,
      );
    }
  }
  const aliases = card.aliases;
  for (const alias of duplicates(aliases)) issues.push(`${where}: alias "${alias}" is repeated`);
  for (const alias of aliases) {
    if (ctx.cardIds.has(alias.toLowerCase()))
      issues.push(`${where}: alias "${alias}" is another card's ID`);
  }
  for (const fact of card.facts) {
    const at = `${where} fact ${fact.factId}`;
    if (fact.cardId !== card.cardId) issues.push(`${at}: cardId is ${fact.cardId}`);
    const host = hostOf(fact.sourceUrl);
    if (host && card.kind === 'component' && ctx.secondaryDomains.has(host)) {
      issues.push(`${at}: secondary source ${host} may back pattern-card facts only`);
    } else if (!host || !(ctx.domains.has(host) || ctx.secondaryDomains.has(host))) {
      issues.push(`${at}: source ${fact.sourceUrl} is not on an allow-listed domain`);
    }
    if (!fact.sourceUrl.includes('#')) {
      warnings.push(`${at}: source has no section anchor; the reviewer confirms the page has none`);
    }
    if (!FACT_DIMENSIONS.has(fact.dimension))
      issues.push(`${at}: unknown dimension "${fact.dimension}"`);
    if (card.kind === 'component' && fact.variants !== 'all') {
      for (const v of fact.variants) {
        if (!card.variants.includes(v))
          issues.push(`${at}: variant ${v} is not in the ${card.family} family`);
      }
    }
  }
}

function checkComponent(card: ComponentCard, issues: string[]): void {
  const where = `card ${card.cardId}`;
  if (card.family !== card.cardId)
    issues.push(`${where}: a family card's ID is its family (${card.family})`);
  for (const v of card.variants) {
    if (!v.startsWith(`${card.family}.`))
      issues.push(`${where}: variant ${v} is not in family ${card.family}`);
  }
  const factIds = new Set(card.facts.map((f) => f.factId));
  for (const [variant, scores] of Object.entries(card.rubric ?? {})) {
    if (!card.variants.includes(variant))
      issues.push(`${where}: rubric for ${variant}, not a variant of the card`);
    for (const [dimension, score] of Object.entries(scores ?? {})) {
      for (const id of score?.factIds ?? []) {
        if (!factIds.has(id))
          issues.push(
            `${where}: rubric ${variant}.${dimension} cites ${id}, not a fact of the card`,
          );
      }
    }
  }
}

function checkPattern(
  card: PatternCard,
  ctx: { patternIds: ReadonlySet<string>; componentFactIds: ReadonlySet<string> },
  issues: string[],
): void {
  const where = `card ${card.cardId}`;
  const { roles, edges } = fragmentShape(card.fragmentDsl);
  if (roles.size === 0) issues.push(`${where}: fragmentDsl has no N line`);
  const inputs = new Set<string>();
  const presets = (value: unknown) => {
    if (value && typeof value === 'object') {
      if ('input' in value && typeof value.input === 'string') inputs.add(value.input);
      for (const v of Object.values(value)) presets(v);
    }
  };
  for (const key of Object.keys(card.defaults.edges ?? {})) {
    if (!edges.has(key))
      issues.push(`${where}: defaults.edges["${key}"] is not an edge of the fragment`);
  }
  for (const key of Object.keys(card.defaults.edgeClassMap ?? {})) {
    if (!edges.has(key))
      issues.push(`${where}: defaults.edgeClassMap["${key}"] is not an edge of the fragment`);
  }
  for (const group of ['policies', 'sinks', 'batchUnit'] as const) {
    for (const key of Object.keys(card.defaults[group] ?? {})) {
      if (!roles.has(key))
        issues.push(`${where}: defaults.${group}["${key}"] is not a role of the fragment`);
    }
  }
  presets(card.defaults);
  for (const input of inputs) {
    if (!card.requiredInputs.includes(input as PatternCard['requiredInputs'][number])) {
      issues.push(`${where}: defaults use input ${input} but requiredInputs does not list it`);
    }
  }
  for (const id of card.requiredFactIds) {
    if (!ctx.componentFactIds.has(id))
      issues.push(`${where}: requiredFactIds names ${id}, not a component-card fact`);
  }
  for (const id of card.companions) {
    if (!ctx.patternIds.has(id)) issues.push(`${where}: companion ${id} is not a pattern card`);
  }
}

export function loadKnowledge(raw: RawKnowledge): KnowledgeLoad {
  const issues: string[] = [];
  const warnings: string[] = [];
  const config = parse('bundle', bundleConfigSchema, raw.bundle, issues);
  const traits = parse('traits', z.array(traitDefinitionSchema), raw.traits, issues);
  const rules = parse('rules', z.array(traitRuleSchema), raw.rules, issues);
  const capabilities = parse('capabilities', z.array(capabilitySchema), raw.capabilities, issues);
  const profiles = parse('profiles', z.array(domainProfileSchema), raw.profiles, issues);
  const checklist = parse('checklist', z.array(checklistRuleSchema), raw.checklist, issues);
  const judgement = parse('judgement', z.array(judgementItemSchema), raw.judgement, issues);
  const dimensionSets = parse(
    'dimension-sets',
    z.array(dimensionSetSchema),
    raw.dimensionSets,
    issues,
  );
  const references = raw.referenceSystems
    .map((r, i) => parse(`reference[${i}]`, referenceSystemSchema, r, issues))
    .filter((r) => r !== null);
  const cards = raw.cards
    .map((c, i) => {
      const id = c && typeof c === 'object' && 'cardId' in c ? String(c.cardId) : String(i);
      return parse(`card ${id}`, knowledgeCardSchema, c, issues);
    })
    .filter((c) => c !== null);
  if (
    issues.length > 0 ||
    !config ||
    !traits ||
    !rules ||
    !capabilities ||
    !profiles ||
    !checklist ||
    !judgement ||
    !dimensionSets
  ) {
    return { ok: false, issues };
  }

  // Unique IDs.
  const facts = cards.flatMap((c) => c.facts);
  const unique: [string, string[]][] = [
    ['trait', traits.map((t) => t.id)],
    ['rule', rules.map((r) => r.ruleId)],
    ['capability', capabilities.map((c) => c.id)],
    ['card', cards.map((c) => c.cardId.toLowerCase())],
    ['fact', facts.map((f) => f.factId)],
    ['checklist rule', checklist.map((c) => c.ruleId)],
    ['judgement item', judgement.map((j) => j.id)],
    ['reference system', references.map((r) => r.id)],
    ['domain profile', profiles.map((p) => p.domain)],
    ['dimension set', dimensionSets.map((d) => d.comparison)],
  ];
  for (const [what, ids] of unique)
    for (const id of duplicates(ids)) issues.push(`${what} ID ${id} is not unique`);

  // Vocabulary and links.
  const traitIds = new Set(traits.map((t) => t.id));
  const known = (where: string, list: readonly string[]) => {
    for (const t of list) if (!traitIds.has(t)) issues.push(`${where}: unknown trait ${t}`);
  };
  const cardIds = new Set(cards.map((c) => c.cardId.toLowerCase()));
  const patternIds = new Set(cards.filter((c) => c.kind === 'pattern').map((c) => c.cardId));
  const factIds = new Set(facts.map((f) => f.factId));
  const componentFactIds = new Set(
    cards.filter((c) => c.kind === 'component').flatMap((c) => c.facts.map((f) => f.factId)),
  );
  const ruleIds = new Set(rules.map((r) => r.ruleId));
  const domains = new Set(config.sourceDomains);
  const secondaryDomains = new Set(config.secondaryDomains ?? []);

  for (const card of cards) {
    checkCard(card, { domains, secondaryDomains, cardIds }, issues, warnings);
    if (card.kind === 'component') checkComponent(card, issues);
    else {
      checkPattern(card, { patternIds, componentFactIds }, issues);
      known(`card ${card.cardId} triggers`, card.triggers.traits ?? []);
    }
  }
  for (const r of rules) {
    known(`rule ${r.ruleId}`, r.when);
    if (r.patternIds.length === 0 && !ENGINE_CHECKED_RULES.has(r.ruleId)) {
      issues.push(`rule ${r.ruleId}: only an engine-checked rule may have no pattern`);
    }
    for (const id of r.patternIds)
      if (!patternIds.has(id)) issues.push(`rule ${r.ruleId}: pattern ${id} does not resolve`);
    for (const id of r.factIds)
      if (!factIds.has(id)) issues.push(`rule ${r.ruleId}: fact ${id} does not resolve`);
  }
  for (const c of capabilities) {
    for (const id of c.ruleIds)
      if (!ruleIds.has(id)) issues.push(`capability ${c.id}: rule ${id} does not resolve`);
    for (const id of c.patternIds)
      if (!patternIds.has(id)) issues.push(`capability ${c.id}: pattern ${id} does not resolve`);
  }
  for (const c of checklist) {
    for (const id of c.factIds)
      if (!factIds.has(id)) issues.push(`checklist ${c.ruleId}: fact ${id} does not resolve`);
    known(`checklist ${c.ruleId} escalation`, c.escalate?.whenTraits ?? []);
    if (!c.ruleId.startsWith(`${c.category}-`))
      issues.push(`checklist ${c.ruleId}: category is ${c.category}`);
  }
  for (const p of profiles) known(`profile ${p.domain}`, p.traits);
  for (const r of references) known(`reference ${r.id}`, r.traits);
  const sets = new Set(dimensionSets.map((d) => d.comparison));
  for (const id of DIMENSION_SET_IDS)
    if (!sets.has(id)) issues.push(`dimension set ${id} is missing`);
  for (const d of dimensionSets) {
    if (!DIMENSION_SET_IDS.includes(d.comparison))
      issues.push(`dimension set ${d.comparison} is not in A§10.4.5`);
    for (const dim of d.dimensions) {
      if (!FACT_DIMENSIONS.has(dim))
        issues.push(`dimension set ${d.comparison}: unknown dimension ${dim}`);
    }
  }
  if (issues.length > 0) return { ok: false, issues };

  // The review gate: an unreviewed card is excluded and reported, never shipped.
  const approved = cards.filter((c) => c.reviewer !== '');
  const excluded = cards
    .filter((c) => c.reviewer === '')
    .map((c) => ({
      cardId: c.cardId,
      reason:
        c.author === AI_DRAFT_AUTHOR
          ? 'AI draft: needs a person to check every fact as its author, then a second reviewer'
          : 'awaiting a second reviewer',
    }))
    .sort(byKey((e) => e.cardId));

  const content: Omit<Knowledge, 'digest'> = {
    version: config.version,
    cards: [...approved].sort(byKey((c) => c.cardId)),
    traits: [...traits].sort(byKey((t) => t.id)),
    rules: [...rules].sort(byKey((r) => r.ruleId)),
    capabilities: [...capabilities].sort(byKey((c) => c.id)),
    dimensionSets: [...dimensionSets].sort(byKey((d) => d.comparison)),
    profiles: [...profiles].sort(byKey((p) => p.domain)),
    referenceSystems: [...references].sort(byKey((r) => r.id)),
    checklist: [...checklist].sort(byKey((c) => c.ruleId)),
    judgement: [...judgement].sort(byKey((j) => j.id)),
  };
  return {
    ok: true,
    knowledge: { ...content, digest: knowledgeDigest(content) },
    authored: [...cards].sort(byKey((c) => c.cardId)),
    excluded,
    warnings,
  };
}
