import type {
  ClaimCatalogEntry,
  CoverageReport,
  Fact,
  PolicyContext,
  RequirementSpec,
} from '@systemcraft/domain';

/** What the `draft_explain` prompt sees, and nothing else (§2.4): claims by ID and subject, never a value. */
export const draftExplainData = (
  spec: Pick<RequirementSpec, 'summary'>,
  policy: Pick<PolicyContext, 'capabilities'>,
  coverage: Pick<CoverageReport, 'capabilities'>,
  components: readonly { id: string; label: string; variant: string }[],
  claims: readonly ClaimCatalogEntry[],
  facts: readonly Fact[],
) => ({
  requirement: spec.summary,
  capabilities: policy.capabilities.map(({ id, level }) => ({
    id,
    level,
    status: coverage.capabilities.find((c) => c.id === id)?.status ?? 'gap',
  })),
  components,
  claims,
  facts: facts.map(({ factId, statement }) => ({ id: factId, statement })),
});
