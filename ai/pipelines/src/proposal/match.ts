import type { CatalogBundle, PatternCard, TopologyProposal, VariantDef } from '@systemcraft/domain';
import { paletteOf } from './palette.js';

// CONTRACTS §3.6: a proposal edge that names a pattern is one edge of that pattern's fragment, found by the roles
// of its two ends. Component type, then what the edge carries, tells apart edges whose roles are the same.

export type Fragment = {
  card: PatternCard;
  nodes: ReadonlyMap<string, VariantDef>;
  edges: { key: string; source: string; target: string; mode: string; flow: string }[];
};

export function fragmentOf(card: PatternCard, catalog: Pick<CatalogBundle, 'variants'>): Fragment {
  const nodes = new Map<string, VariantDef>();
  const variants = paletteOf(catalog);
  const edges: Fragment['edges'] = [];
  for (const statement of card.fragmentDsl.split(/\n|\|/).map((s) => s.trim())) {
    const [kind, a = '', b = '', c = ''] = statement.split(/\s+/);
    if (kind === 'N') {
      const variant = variants.find((v) => v.id === b);
      if (variant) nodes.set(a, variant);
    } else if (kind === 'E') {
      const [source = '', target = ''] = a.split('->');
      edges.push({ key: a, source, target, mode: b, flow: c.replace(/\(miss\)$/, '') });
    }
  }
  return { card, nodes, edges };
}

type ProposalEdge = TopologyProposal['edges'][number];
const FLOW = { reads: 'r', writes: 'w', both: 'rw', auto: '' } as const;

/** The one fragment edge this edge is, or null when none or several fit. */
export function matchEdge(
  fragment: Fragment,
  edge: Pick<ProposalEdge, 'mode' | 'carries' | 'classMap'>,
  source: VariantDef,
  target: VariantDef,
): Fragment['edges'][number] | null {
  const ends = (test: (fragmentEnd: VariantDef, end: VariantDef) => boolean) =>
    fragment.edges.filter((e) => {
      const [from, to] = [fragment.nodes.get(e.source), fragment.nodes.get(e.target)];
      return e.mode === edge.mode && from && to && test(from, source) && test(to, target);
    });
  let found = ends((a, b) => a.role === b.role);
  const narrow = (next: typeof found) => {
    if (found.length > 1 && next.length > 0) found = next;
  };
  narrow(ends((a, b) => a.family === b.family));
  const presets = fragment.card.defaults.edgeClassMap ?? {};
  narrow(found.filter((e) => edge.classMap !== undefined && presets[e.key] === edge.classMap));
  narrow(found.filter((e) => e.flow === FLOW[edge.carries]));
  return found.length === 1 ? (found[0] ?? null) : null;
}

/** The fragment role a node that cites the pattern plays, or null when none or several fit. */
export function matchNode(fragment: Fragment, variant: VariantDef): string | null {
  for (const same of [
    (v: VariantDef) => v.id === variant.id,
    (v: VariantDef) => v.family === variant.family,
    (v: VariantDef) => v.role === variant.role,
  ]) {
    const roles = [...fragment.nodes].filter(([, v]) => same(v)).map(([role]) => role);
    if (roles.length > 0) return roles.length === 1 ? (roles[0] ?? null) : null;
  }
  return null;
}
