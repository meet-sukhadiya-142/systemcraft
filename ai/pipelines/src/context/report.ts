import type {
  CatalogBundle,
  Fact,
  GroundingContext,
  IssuedClaim,
  ScenarioSet,
} from '@systemcraft/domain';
import type { TradeOffOption } from '@systemcraft/quality';

/** What the `report` prompt sees, and nothing else (§2.4): claims by ID and subject, never a stored value. */
export const reportData = (
  question: string,
  set: ScenarioSet,
  options: readonly TradeOffOption[],
  catalog: Pick<CatalogBundle, 'variants'>,
  facts: readonly Fact[],
  context: GroundingContext,
  /** Dimensions the stored comparison answers itself: code states them, so they are not asked for. */
  dimensions: readonly string[],
) => ({
  question,
  outcome: set.comparison.outcome,
  recommendedOptionId: set.comparison.recommendation?.optionId ?? null,
  options: options.map(({ optionId, kind, patch, nodes }) => ({
    optionId,
    label: set.options.find((o) => o.optionId === optionId)?.label ?? optionId,
    kind,
    changes: patch?.moves.map((m) => m.moveId) ?? [],
    components: [
      ...new Set(
        nodes.map((n) => catalog.variants.find((v) => v.id === n.variant)?.label ?? n.variant),
      ),
    ],
    dimensions,
    // Only these support a pro or con of this option, and only in the dimension given.
    facts: context.bindings
      .filter((b) => b.optionId === optionId)
      .map(({ factId, dimension }) => ({ factId, dimension })),
  })),
  facts: facts.map(({ factId, statement }) => ({ id: factId, statement })),
  claims: context.issuedClaims.map(selectable),
});

const selectable = ({ claimId, subject, metric, optionId, regime }: IssuedClaim) => ({
  claimId,
  subject,
  metric,
  ...(optionId === undefined ? {} : { optionId }),
  ...(regime === undefined ? {} : { regime }),
});
