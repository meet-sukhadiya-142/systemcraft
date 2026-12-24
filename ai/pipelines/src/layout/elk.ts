import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';

// AIA-05 (§2.7): the same graph always gets the same coordinates. Nodes and edges go in by ID, the options are fixed,
// and elkjs layered layout uses no randomness. Sizes and spacing match the editor's Tidy.

const NODE = { width: 236, height: 110 };
const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.layered.spacing.nodeNodeBetweenLayers': '90',
  'elk.spacing.nodeNode': '48',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.spacing.edgeNode': '60',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
};

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** An edge between two components that one caller also calls (cache → database) is left out, so both share a layer. */
function layeringEdges(edges: readonly EdgeSpec[]): EdgeSpec[] {
  const callers = (id: string) => edges.filter((e) => e.target === id).map((e) => e.source);
  return edges.filter((e) => {
    const ofTarget = new Set(callers(e.target));
    return !callers(e.source).some((caller) => caller !== e.target && ofTarget.has(caller));
  });
}

export async function layoutOf(
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>,
): Promise<ArchitectureDoc['layout']> {
  // Loaded on first use: it is large, and only a draft needs it.
  const { default: elk } = await import('elkjs/lib/elk.bundled.js');
  const graph = await new elk.default().layout({
    id: 'root',
    layoutOptions: OPTIONS,
    children: [...doc.nodes].sort(byId).map(({ id }) => ({ id, ...NODE })),
    edges: layeringEdges(doc.edges)
      .sort(byId)
      .map(({ id, source, target }) => ({ id, sources: [source], targets: [target] })),
  });
  return Object.fromEntries(
    (graph.children ?? []).map(({ id, x = 0, y = 0 }) => [
      id,
      { x: Math.round(x), y: Math.round(y) },
    ]),
  );
}
