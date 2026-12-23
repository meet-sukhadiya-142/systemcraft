import type {
  ArchitectureDoc,
  Bundles,
  ChecklistRule,
  ComputedFinding,
  Counterfactual,
  KnowledgeSubset,
  PolicyContext,
  ValidResult,
} from '@systemcraft/domain';
import { designGraph } from '@systemcraft/knowledge';
import { RULES } from './rules.js';

// G5 design checklist (A§10.4.6, module 10 §2.7): evaluates the rule catalogue as predicate IDs over (doc, result,
// policy) with traits from policy.traits. Findings are advisory, counted by severity and never merged into a score;
// the server adds the ID and target when it stores them (CONTRACTS §3.7).

const RANK: Record<ComputedFinding['severity'], number> = { error: 0, warn: 1, info: 2 };

/** A rule's severity for this policy: its escalation applies when every listed trait is active. */
export function severityOf(
  rule: ChecklistRule,
  policy: PolicyContext,
): ComputedFinding['severity'] {
  if (rule.escalate && rule.escalate.whenTraits.every((t) => policy.traits.includes(t)))
    return 'error';
  return rule.severity === 'warning' ? 'warn' : rule.severity;
}

/** Errors first, then warnings, then information; ties by rule and node. */
export const compareFindings = (a: ComputedFinding, b: ComputedFinding): number =>
  RANK[a.severity] - RANK[b.severity] ||
  (a.item < b.item ? -1 : a.item > b.item ? 1 : 0) ||
  (a.nodeIds.join(',') < b.nodeIds.join(',')
    ? -1
    : a.nodeIds.join(',') > b.nodeIds.join(',')
      ? 1
      : 0);

export function checklist(
  doc: ArchitectureDoc,
  result: ValidResult,
  policy: PolicyContext,
  k: KnowledgeSubset,
  bundles: Bundles,
  counterfactuals: readonly Counterfactual[] = [],
): ComputedFinding[] {
  const g = designGraph(doc, bundles);
  const findings: ComputedFinding[] = [];
  for (const rule of k.checklist) {
    if (rule.priority !== 'P0') continue;
    const check = Object.hasOwn(RULES, rule.predicateId) ? RULES[rule.predicateId] : undefined;
    if (!check) continue;
    const severity = severityOf(rule, policy);
    for (const hit of check({ doc, result, policy, bundles, g, rule, counterfactuals })) {
      findings.push({
        source: 'checklist',
        item: rule.ruleId,
        severity,
        nodeIds: [...new Set(hit.nodeIds)].sort(),
        message: `${hit.detail}. Fix: ${rule.fix.text}.`,
        ...(rule.fix.moveId ? { fixMoveId: rule.fix.moveId } : {}),
      });
    }
  }
  return findings.sort(compareFindings);
}
