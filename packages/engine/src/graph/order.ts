import type { ResolvedGraph } from '../resolve/resolve.js';

// A§8.2: Kahn's algorithm with ties broken by node ID, so every runtime visits nodes in the same order. Returns the
// nodes left over when the graph has a cycle (V4 reports them).
export function topologicalOrder(graph: Pick<ResolvedGraph, 'nodes' | 'edges'>): {
  order: string[];
  cyclic: string[];
} {
  const indegree = new Map<string, number>();
  for (const id of graph.nodes.keys()) {
    indegree.set(id, 0);
  }
  for (const edge of graph.edges) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }
  const ready = [...indegree]
    .filter(([, degree]) => degree === 0)
    .map(([id]) => id)
    .sort();
  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift();
    if (id === undefined) {
      break;
    }
    order.push(id);
    const released: string[] = [];
    for (const edge of graph.edges) {
      if (edge.source !== id) {
        continue;
      }
      const degree = (indegree.get(edge.target) ?? 0) - 1;
      indegree.set(edge.target, degree);
      if (degree === 0) {
        released.push(edge.target);
      }
    }
    ready.push(...released);
    ready.sort();
  }
  const cyclic = [...graph.nodes.keys()].filter((id) => !order.includes(id)).sort();
  return { order, cyclic };
}
