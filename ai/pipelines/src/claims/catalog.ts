import type { ClaimCatalogEntry, IssuedClaim, NodeSpec, ValidResult } from '@systemcraft/domain';

/** Entries the planner sees (CONTRACTS §3.7). */
export const CLAIM_CATALOG_MAX = 40;

const mentions = (question: string, name: string): boolean => {
  const literal = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return literal !== '' && new RegExp(`(?<![\\w-])${literal}(?![\\w-])`).test(question);
};

/**
 * What `advisor_plan` may name in `explainMetric`: IDs and subjects of the pinned run, never values. Subjects the
 * question names come first, then bottlenecks and failed checks, then the rest in issue order.
 */
export function claimCatalog(
  claims: readonly IssuedClaim[],
  question: string,
  nodes: readonly Pick<NodeSpec, 'id' | 'label'>[],
  result: ValidResult,
): ClaimCatalogEntry[] {
  const asked = question.normalize('NFC').toLowerCase();
  const named = new Set(
    nodes.filter((n) => mentions(asked, n.id) || mentions(asked, n.label)).map((n) => n.id),
  );
  const strained = new Set(
    Object.values(result.regimes).flatMap((regime) =>
      Object.entries(regime.nodes)
        .filter(([, node]) => node.health === 'critical')
        .map(([id]) => id),
    ),
  );
  if (result.ceilings.breaksAtNodeId !== undefined) strained.add(result.ceilings.breaksAtNodeId);
  const priority = ({ subject, comparator }: IssuedClaim) =>
    named.has(subject) ? 0 : strained.has(subject) || comparator === 'violates' ? 1 : 2;
  return [...claims]
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, CLAIM_CATALOG_MAX)
    .map(({ claimId, subject, metric, regime }) => ({
      claimId,
      subject,
      metric,
      ...(regime === undefined ? {} : { regime }),
    }));
}
