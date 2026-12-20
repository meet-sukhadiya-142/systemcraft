import type { EdgeRule, ResolveEdgeRuleFn, VariantDef } from '@systemcraft/domain';

// CONTRACTS §3.2: the single first-match resolver shared by the canvas, V3 in the engine, the DSL parser and the
// fixtures. The FIRST rule whose roles and variant filters match decides; the edge is valid only if that rule lists
// its mode. With no mode, the rule's first mode is the default the canvas uses when connecting.

/** `client.*` matches every variant of the family; any other pattern is an exact variant ID. */
export function matchesVariantGlob(pattern: string, variantId: string): boolean {
  return pattern.endsWith('.*')
    ? variantId.startsWith(pattern.slice(0, -1))
    : pattern === variantId;
}

function filterAllows(patterns: readonly string[] | undefined, variantId: string): boolean {
  return (
    patterns === undefined || patterns.some((pattern) => matchesVariantGlob(pattern, variantId))
  );
}

export function firstMatchingRule(
  rules: readonly EdgeRule[],
  source: Pick<VariantDef, 'id' | 'role'>,
  target: Pick<VariantDef, 'id' | 'role'>,
): EdgeRule | undefined {
  return rules.find(
    (rule) =>
      rule.from === source.role &&
      rule.to === target.role &&
      filterAllows(rule.fromVariants, source.id) &&
      filterAllows(rule.toVariants, target.id),
  );
}

export const resolveEdgeRule: ResolveEdgeRuleFn = (rules, source, target, mode) => {
  const rule = firstMatchingRule(rules, source, target);
  if (rule === undefined) {
    return { ok: false, code: 'E_EDGE_PAIR', allowedModes: [] };
  }
  if (mode !== undefined && !rule.modes.includes(mode)) {
    return { ok: false, code: 'E_EDGE_PAIR', allowedModes: [...rule.modes] };
  }
  return { ok: true, rule, defaultMode: rule.modes[0] };
};
