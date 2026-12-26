import type {
  ArchitectureDoc,
  ClaimCatalogEntry,
  ComputedFinding,
  CoverageReport,
  Fact,
  JudgementItem,
  Move,
  PolicyContext,
  RequirementSpec,
  ValidResult,
} from '@systemcraft/domain';
import { missesOf } from './architect.js';
import { asNamed, nameOf } from '../proposal/palette.js';
import { printDsl } from './dsl.js';

/** What the rubric J1–J8 asks about. Prices, sizes and limits are the engine's subject, not the reviewer's. */
const JUDGED = new Set([
  'consistency',
  'idempotency',
  'dlqHandling',
  'ordering',
  'eventualCompletion',
  'reliability',
  'blastRadius',
  'availability',
  'durability',
  'security',
  'authThrottling',
  'wafAuth',
  'effort',
]);
const MAX_FACTS = 160;

/**
 * The facts a review may cite. A design of twenty components has over three hundred, under half of them about judgement.
 * Past the limit each card gives one in turn: cut by ID, only the first few components would be reviewed.
 */
export function reviewFacts(
  facts: readonly Fact[],
  about: ReadonlySet<string> = JUDGED,
  most = MAX_FACTS,
): Fact[] {
  const cards = new Map<string, Fact[]>();
  for (const fact of facts) {
    if (!about.has(fact.dimension)) continue;
    cards.set(fact.cardId, [...(cards.get(fact.cardId) ?? []), fact]);
  }
  const lists = [...cards.values()];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, turn) => lists.flatMap((l) => l.slice(turn, turn + 1)))
    .flat()
    .slice(0, most);
}

/** The components a change is about: its node, or both ends of its connection with the caller first. */
export function componentsOf(move: Move, doc: Pick<ArchitectureDoc, 'edges'>): string[] {
  const [target = ''] = move.targetIds;
  const edge = doc.edges.find((e) => e.id === target);
  return edge ? [edge.source, edge.target] : [target];
}

/**
 * What the `review` prompt sees, and nothing else (A§10.9): the review is blind, so nothing here says that a model made
 * the design, which one, or why it chose a part. The rubric and the evidence are part of the data, and the data is what
 * the cache is keyed on: the same graph with another rubric, requirement or fact is reviewed again.
 */
export const reviewData = (
  spec: Pick<RequirementSpec, 'summary' | 'unmapped'> | null,
  policy: Pick<PolicyContext, 'capabilities'>,
  doc: ArchitectureDoc,
  result: ValidResult,
  coverage: Pick<CoverageReport, 'capabilities' | 'rules'> | null,
  known: readonly ComputedFinding[],
  rubric: readonly JudgementItem[],
  moves: readonly Move[],
  claims: readonly ClaimCatalogEntry[],
  facts: readonly Fact[],
) => ({
  requirement: spec && { summary: spec.summary, alsoAskedFor: spec.unmapped },
  capabilities: policy.capabilities.map(({ id, level }) => ({
    id,
    level,
    status: coverage?.capabilities.find((c) => c.id === id)?.status ?? 'not_assessed',
  })),
  design: printDsl(asNamed(doc)),
  components: doc.nodes.map((n) => ({ id: n.id, label: n.label, variant: nameOf(n) })),
  alreadyFound: {
    misses: missesOf(result),
    brokenRules: (coverage?.rules ?? [])
      .filter((r) => r.status === 'violated')
      .map(({ ruleId, reason }) => ({ ruleId, reason })),
    checklist: known.map(({ item, nodeIds }) => ({ item, components: nodeIds })),
  },
  rubric: rubric.map(({ id, question }) => ({ id, question })),
  changes: moves.map((move) => ({ moveId: move.moveId, components: componentsOf(move, doc) })),
  claims,
  facts: facts.map(({ factId, statement }) => ({ id: factId, statement })),
});
