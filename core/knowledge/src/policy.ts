import {
  type ArchitectureDoc,
  type Bundles,
  type ConfirmedRequirement,
  hashCanonical,
  type KnowledgeSubset,
  type PolicyContext,
  type PredicateOutcome,
  type RequirementSpec,
  type SearchLock,
  type TraitId,
  type TraitRule,
  type ValidResult,
} from '@systemcraft/domain';
import { evaluatePredicate } from './evaluate-predicate.js';

// CONTRACTS §3.5 PolicyContext (module 10 §2.6): built per request or per job from the pinned requirement revision and
// locks, never once at startup. Arrays are emitted sorted by ID so the canonical digest is stable.

type Requirement = Pick<ConfirmedRequirement, 'rev' | 'spec' | 'traits' | 'confirmed'>;

const byId =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

const sortLocks = (locks: readonly SearchLock[]): SearchLock[] =>
  [...locks].sort(byId((l) => `${l.nodeId}\u0000${l.what}`));

/** MUST and MUST NOT rules that apply: every `when` trait active, or named by a confirmed capability. */
function applicableRules(
  traits: ReadonlySet<TraitId>,
  capabilityIds: readonly string[],
  k: KnowledgeSubset,
): TraitRule[] {
  const viaCapability = new Set(
    k.capabilities.filter((c) => capabilityIds.includes(c.id)).flatMap((c) => c.ruleIds),
  );
  return k.rules
    .filter((r) => r.level !== 'SHOULD')
    .filter((r) => r.when.every((t) => traits.has(t)) || viaCapability.has(r.ruleId))
    .sort(byId((r) => r.ruleId));
}

function capabilitiesOf(spec: RequirementSpec, k: KnowledgeSubset): PolicyContext['capabilities'] {
  const known = new Map(k.capabilities.map((c) => [c.id, c]));
  const levels = new Map<string, 'must' | 'should'>();
  for (const c of spec.capabilities) {
    if (!known.has(c.id)) continue;
    // A capability listed twice keeps its stronger level.
    if (levels.get(c.id) !== 'must') levels.set(c.id, c.level);
  }
  return [...levels]
    .map(([id, level]) => ({ id, level, predicateId: known.get(id)!.predicateId }))
    .sort(byId((c) => c.id));
}

const knownTraits = (traits: readonly TraitId[], k: KnowledgeSubset): TraitId[] => {
  const vocabulary = new Set(k.traits.map((t) => t.id));
  return [...new Set(traits)].filter((t) => vocabulary.has(t)).sort();
};

export function policyFor(
  requirement: Requirement | null,
  locks: readonly SearchLock[],
  k: KnowledgeSubset,
): PolicyContext {
  if (!requirement) {
    return {
      requirementRev: null,
      source: 'none',
      capabilities: [],
      traits: [],
      rules: [],
      locks: sortLocks(locks),
      knowledgeDigest: k.digest,
    };
  }
  const traits = knownTraits(requirement.traits, k);
  const capabilities = capabilitiesOf(requirement.spec, k);
  return {
    requirementRev: requirement.rev,
    source: requirement.confirmed ? 'confirmed' : 'proposed',
    capabilities,
    traits,
    rules: applicableRules(
      new Set(traits),
      capabilities.filter((c) => c.level === 'must').map((c) => c.id),
      k,
    ),
    locks: sortLocks(locks),
    knowledgeDigest: k.digest,
  };
}

/**
 * A draft's own policy: the confirmed capabilities, traits and rules stay as they are (never weakened), and the
 * extraction's capabilities and traits are added. A confirmed `must` is never lowered to `should`.
 */
export function proposedPolicy(
  confirmed: PolicyContext,
  extracted: { spec: RequirementSpec; traits: TraitId[] },
  k: KnowledgeSubset,
): PolicyContext {
  const merged = new Map(confirmed.capabilities.map((c) => [c.id, c]));
  for (const c of capabilitiesOf(extracted.spec, k)) {
    const existing = merged.get(c.id);
    if (!existing || (existing.level === 'should' && c.level === 'must')) merged.set(c.id, c);
  }
  const capabilities = [...merged.values()].sort(byId((c) => c.id));
  const traits = knownTraits([...confirmed.traits, ...extracted.traits], k);
  const rules = new Map(confirmed.rules.map((r) => [r.ruleId, r]));
  const musts = capabilities.filter((c) => c.level === 'must').map((c) => c.id);
  for (const r of applicableRules(new Set(traits), musts, k)) rules.set(r.ruleId, r);
  return {
    ...confirmed,
    source: 'proposed',
    capabilities,
    traits,
    rules: [...rules.values()].sort(byId((r) => r.ruleId)),
  };
}

/** Lowercase hex SHA-256 of the canonical JSON of the whole policy, arrays in ID order (errata 2026-12-19). */
export function policyDigest(policy: PolicyContext): string {
  return hashCanonical({
    ...policy,
    capabilities: [...policy.capabilities].sort(byId((c) => c.id)),
    traits: [...policy.traits].sort(),
    rules: [...policy.rules].sort(byId((r) => r.ruleId)),
    locks: sortLocks(policy.locks),
  });
}

// ── Eligibility: the hard block of KNW-FR-14 ──────────────────────────────────────────────────

export interface Eligibility {
  /** No must-capability gap and no violated MUST or MUST NOT rule. */
  eligible: boolean;
  gaps: { capabilityId: string; outcome: PredicateOutcome }[];
  violations: { ruleId: string; level: 'MUST' | 'MUST_NOT'; outcome: PredicateOutcome }[];
}

/**
 * Whether a design may be recommended, kept by search or applied by the Architect under `policy`. A must-capability
 * gap or a violated MUST/MUST NOT rule is a hard block (A§10.4.4, D-19); drafts show the same result as soft gaps.
 */
export function eligibility(
  doc: ArchitectureDoc,
  result: ValidResult | null,
  policy: PolicyContext,
  bundles: Bundles,
): Eligibility {
  const gaps = policy.capabilities
    .filter((c) => c.level === 'must')
    .map((c) => ({
      capabilityId: c.id,
      outcome: evaluatePredicate(c.predicateId, doc, result, policy, bundles),
    }))
    .filter((g) => g.outcome.status === 'fail');
  const violations = policy.rules
    .filter((r): r is TraitRule & { level: 'MUST' | 'MUST_NOT' } => r.level !== 'SHOULD')
    .map((r) => ({
      ruleId: r.ruleId,
      level: r.level,
      outcome: evaluatePredicate(r.predicateId, doc, result, policy, bundles),
    }))
    .filter((v) => v.outcome.status === 'fail');
  return { eligible: gaps.length === 0 && violations.length === 0, gaps, violations };
}

/** The predicates that read an engine result; every other one depends on the design alone. */
export const RESULT_PREDICATES: ReadonlySet<string> = new Set([
  'no_data_loss',
  'batch_window',
  'hot_keys_mitigated',
]);

/**
 * The first requirement a design breaks whatever its engine result is, or null. A search rules such designs out without
 * evaluating them; `eligibility` still has the last word on the others.
 */
export function blockedByDesign(
  doc: ArchitectureDoc,
  policy: PolicyContext,
  bundles: Bundles,
): string | null {
  const report = eligibility(
    doc,
    null,
    {
      ...policy,
      capabilities: policy.capabilities.filter((c) => !RESULT_PREDICATES.has(c.predicateId)),
      rules: policy.rules.filter((r) => !RESULT_PREDICATES.has(r.predicateId)),
    },
    bundles,
  );
  return report.gaps[0]?.capabilityId ?? report.violations[0]?.ruleId ?? null;
}
