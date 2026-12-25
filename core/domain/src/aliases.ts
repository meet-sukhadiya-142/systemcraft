import type { VariantAlias } from './schemas/catalog.js';
import type { ArchitectureDoc, NodeSpec } from './schemas/graph.js';

// D-47 palette change: documents saved before the change name retired variants. Readers move each such node
// to its replacement before use; the alias's config fills only what the node does not set. Pure.

export interface AliasedNode {
  nodeId: string;
  from: string;
  to: string;
}

/** The node with its retired variant replaced, or the node itself when no alias applies. */
export function aliasNode(node: NodeSpec, aliases: readonly VariantAlias[]): NodeSpec {
  const alias = aliases.find((a) => a.from === node.variant);
  if (!alias) return node;
  return {
    ...node,
    type: alias.type,
    variant: alias.to,
    ...(alias.tier !== undefined && node.tier !== undefined ? { tier: alias.tier } : {}),
    config: { ...(alias.config ?? {}), ...node.config },
  };
}

/** The document with every retired variant replaced, and the nodes that moved (in document order). */
export function applyVariantAliases(
  doc: ArchitectureDoc,
  aliases: readonly VariantAlias[],
): { doc: ArchitectureDoc; moved: AliasedNode[] } {
  const moved: AliasedNode[] = [];
  const nodes = doc.nodes.map((node) => {
    const next = aliasNode(node, aliases);
    if (next !== node) moved.push({ nodeId: node.id, from: node.variant, to: next.variant });
    return next;
  });
  return moved.length === 0 ? { doc, moved } : { doc: { ...doc, nodes }, moved };
}
