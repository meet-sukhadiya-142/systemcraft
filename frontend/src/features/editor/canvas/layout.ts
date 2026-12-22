import type { ArchitectureDoc } from '@systemcraft/domain';
import { NODE_HEIGHT, NODE_WIDTH } from './types';

/** Tidy (L): a left-to-right layered layout from elkjs, loaded only when first used. */
export async function tidyLayout(
  doc: ArchitectureDoc,
): Promise<Record<string, { x: number; y: number }>> {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const elk = new ELK();
  const graph = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.layered.spacing.nodeNodeBetweenLayers': '90',
      'elk.spacing.nodeNode': '48',
      // Network simplex keeps the main chain straight and lifts nodes that a longer edge bypasses, and
      // the edge–node spacing stops that edge being drawn straight through them.
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.spacing.edgeNode': '60',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
    children: doc.nodes.map((n) => ({ id: n.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: layeringEdges(doc).map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  });
  const out: Record<string, { x: number; y: number }> = {};
  for (const child of graph.children ?? []) out[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  return out;
}

/**
 * Edges elk should layer by. An edge between two siblings (u → v where some w calls both) is left out,
 * so a cache and the database behind it share one tier instead of stretching the chain by a column.
 * React Flow still draws every edge.
 */
export function layeringEdges(doc: ArchitectureDoc): ArchitectureDoc['edges'] {
  const parents = new Map<string, Set<string>>();
  for (const e of doc.edges) {
    const set = parents.get(e.target) ?? new Set<string>();
    set.add(e.source);
    parents.set(e.target, set);
  }
  return doc.edges.filter((e) => {
    const ofSource = parents.get(e.source);
    const ofTarget = parents.get(e.target);
    if (!ofSource || !ofTarget) return true;
    for (const w of ofSource) if (w !== e.target && ofTarget.has(w)) return false;
    return true;
  });
}
