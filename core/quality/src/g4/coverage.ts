import type {
  ArchitectureDoc,
  Bundles,
  CoverageReport,
  KnowledgeSubset,
  PolicyContext,
  PredicateOutcome,
  RequirementSpec,
  ValidResult,
} from '@systemcraft/domain';
import { evaluatePredicate } from '@systemcraft/knowledge';

// G4 must-capability coverage (A§10.4.4, module 10 §2.6): a report over evaluatePredicate, never a score. With no musts
// and no MUST / MUST NOT rule it is `not_assessed` ("no confirmed requirements"), never 100 %.

const evidenceOf = (o: PredicateOutcome) => [
  ...o.evidence.nodeIds,
  ...o.evidence.edgeIds,
  ...o.evidence.pointers,
];

export function coverage(
  spec: RequirementSpec,
  doc: ArchitectureDoc,
  result: ValidResult,
  k: KnowledgeSubset,
  policy: PolicyContext,
  bundles: Bundles,
): CoverageReport {
  const known = new Map(k.capabilities.map((c) => [c.id, c]));
  const listed = new Map(policy.capabilities.map((c) => [c.id, c]));
  // A capability in the spec but not in the pinned policy (unknown to this bundle) can never be covered.
  for (const c of spec.capabilities) {
    if (!listed.has(c.id)) {
      listed.set(c.id, {
        id: c.id,
        level: c.level,
        predicateId: known.get(c.id)?.predicateId ?? '',
      });
    }
  }
  const capabilities = [...listed.values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((c) => {
      const outcome = c.predicateId
        ? evaluatePredicate(c.predicateId, doc, result, policy, bundles)
        : null;
      return {
        id: c.id,
        level: c.level,
        status: outcome?.status === 'pass' ? ('covered' as const) : ('gap' as const),
        evidence: outcome ? evidenceOf(outcome) : ['unknown capability in this knowledge bundle'],
        ...(outcome && outcome.status !== 'pass' && outcome.reason
          ? { reason: outcome.reason }
          : {}),
      };
    });
  const rules = policy.rules
    .filter((r) => r.level !== 'SHOULD')
    .map((r) => {
      const outcome = evaluatePredicate(r.predicateId, doc, result, policy, bundles);
      return {
        ruleId: r.ruleId,
        level: r.level as 'MUST' | 'MUST_NOT',
        status:
          outcome.status === 'pass'
            ? ('kept' as const)
            : outcome.status === 'fail'
              ? ('violated' as const)
              : ('not_applicable' as const),
        evidence: evidenceOf(outcome),
        ...(outcome.reason ? { reason: outcome.reason } : {}),
      };
    });
  const musts = capabilities.filter((c) => c.level === 'must');
  const covered = musts.filter((c) => c.status === 'covered').length;
  const violated = rules.some((r) => r.status === 'violated');
  const assessed = musts.length > 0 || rules.length > 0;
  return {
    capabilities,
    rules,
    mustCoverage: musts.length === 0 ? 'not_assessed' : covered / musts.length,
    status: !assessed ? 'not_assessed' : covered === musts.length && !violated ? 'pass' : 'gaps',
  };
}
