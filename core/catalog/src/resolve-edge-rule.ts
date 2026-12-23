import type { EdgeRule } from '@systemcraft/domain';

export type EdgeMode = 'sync' | 'async';

export type EdgeRuleResult =
  | { ok: true; rule: EdgeRule; defaultMode: EdgeMode }
  | { ok: false; code: 'E_EDGE_PAIR'; allowedModes: EdgeMode[]; rule?: EdgeRule };

interface Endpoint {
  id: string;
  role: EdgeRule['from'];
}

/** Matches a variant ID against a glob where `*` stands for any run of characters. */
export function matchesGlob(glob: string, value: string): boolean {
  const parts = glob.split('*');
  if (parts.length === 1) return glob === value;
  const [head = '', ...rest] = parts;
  const tail = rest.pop() ?? '';
  if (!value.startsWith(head) || !value.endsWith(tail)) return false;
  let cursor = head.length;
  const end = value.length - tail.length;
  for (const part of rest) {
    const found = value.indexOf(part, cursor);
    if (found < 0 || found + part.length > end) return false;
    cursor = found + part.length;
  }
  return cursor <= end;
}

const filterMatches = (globs: readonly string[] | undefined, id: string): boolean =>
  globs === undefined || globs.some((glob) => matchesGlob(glob, id));

/**
 * The single first-match edge-rule resolver (CONTRACTS §3.2, COMPONENT-TAXONOMY §3): the FIRST rule whose
 * roles and variant filters match decides, and the edge is valid only if that rule lists the mode. Shared by
 * validation rule V3, the canvas and the DSL parser so they can never disagree.
 */
export function resolveEdgeRule(
  rules: readonly EdgeRule[],
  source: Endpoint,
  target: Endpoint,
  mode?: EdgeMode,
): EdgeRuleResult {
  const rule = rules.find(
    (candidate) =>
      candidate.from === source.role &&
      candidate.to === target.role &&
      filterMatches(candidate.fromVariants, source.id) &&
      filterMatches(candidate.toVariants, target.id),
  );
  if (!rule) return { ok: false, code: 'E_EDGE_PAIR', allowedModes: [] };
  if (mode !== undefined && !rule.modes.includes(mode)) {
    return { ok: false, code: 'E_EDGE_PAIR', allowedModes: [...rule.modes], rule };
  }
  return { ok: true, rule, defaultMode: rule.modes[0] };
}
