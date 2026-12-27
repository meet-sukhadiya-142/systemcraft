import type { VariantAlias } from './schemas/catalog.js';
import type { ArchitectureDoc, NodeSpec } from './schemas/graph.js';

// D-47 palette change: documents saved before the change name retired variants. Readers move each such node
// to its replacement before use; the alias's config fills only what the node does not set. Pure.

export interface AliasedNode {
  nodeId: string;
  from: string;
  to: string;
}

/** An Aurora cluster: one writer, and readers of the same class on the same storage (A§5.6). */
export const isAurora = ({ variant }: Pick<NodeSpec, 'variant'>): boolean =>
  variant === 'rdbms.aurora' || variant === 'rdbms.auroraMysql';

/**
 * Until 2026-12-27 Aurora was offered with the deployments of RDS, which billed servers nobody chose. A node saved with
 * one is read as a cluster with the readers it names; one that was in several zones keeps at least one, to stay there.
 */
export function withoutRdsDeployment(node: NodeSpec): NodeSpec {
  if (!isAurora(node) || !('deployment' in node.config)) return node;
  const { deployment, ...config } = node.config;
  const named = typeof config['readReplicas'] === 'number' ? config['readReplicas'] : 0;
  return {
    ...node,
    config: { ...config, readReplicas: deployment === 'singleAz' ? named : Math.max(1, named) },
  };
}

/** The node with its retired variant replaced, or the node itself when no alias applies. */
export function aliasNode(node: NodeSpec, aliases: readonly VariantAlias[]): NodeSpec {
  const alias = aliases.find((a) => a.from === node.variant);
  if (!alias) return withoutRdsDeployment(node);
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
    if (next.variant !== node.variant)
      moved.push({ nodeId: node.id, from: node.variant, to: next.variant });
    return next;
  });
  const changed = nodes.some((node, i) => node !== doc.nodes[i]);
  return { doc: changed ? { ...doc, nodes } : doc, moved };
}
