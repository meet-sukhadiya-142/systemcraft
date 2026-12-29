import { type ArchitectureDoc, MAX_EDGES, MAX_NODES } from '@systemcraft/domain';

// The graph size limits of CONTRACTS §3.1, enforced where components and connections are added, so a
// design never grows into one the server refuses to save.

export const TOO_MANY_NODES = `A design can have at most ${MAX_NODES} components`;
export const TOO_MANY_EDGES = `A design can have at most ${MAX_EDGES} connections`;

/** Why adding this many components and connections is refused, or null when they fit. */
export function sizeProblem(
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>,
  addNodes: number,
  addEdges: number,
): string | null {
  if (doc.nodes.length + addNodes > MAX_NODES) return TOO_MANY_NODES;
  if (doc.edges.length + addEdges > MAX_EDGES) return TOO_MANY_EDGES;
  return null;
}

/** The components and connections a duplicate of these components adds. */
export function duplicateSize(doc: Pick<ArchitectureDoc, 'edges'>, nodeIds: readonly string[]) {
  const picked = new Set(nodeIds);
  return {
    nodes: picked.size,
    edges: doc.edges.filter((e) => picked.has(e.source) && picked.has(e.target)).length,
  };
}

const LABEL_MAX = 60;
const COPY = ' copy';

/**
 * The name of a copy: the name and " copy", cut by whole characters (code points, as the server counts
 * them) so the suffix always fits and an emoji is never split into half a surrogate pair.
 */
export function copyLabel(label: string): string {
  const chars = [...label];
  const room = LABEL_MAX - COPY.length;
  const kept = chars.length > room ? chars.slice(0, room).join('').trimEnd() : label;
  return `${kept}${COPY}`;
}
