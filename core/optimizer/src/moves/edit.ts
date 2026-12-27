import {
  type ArchitectureDoc,
  type EdgeSpec,
  edgeId,
  type Move,
  type MoveError,
  type NodeSpec,
} from '@systemcraft/domain';

export type Rewrite = (doc: ArchitectureDoc, move: Move) => ArchitectureDoc | MoveError;

export const omit = <T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !(keys as PropertyKey[]).includes(key)),
  ) as Omit<T, K>;

export const refuse = (
  move: Move,
  message: string,
  code: MoveError['code'] = 'E_MOVE_PRECONDITION',
  ruleId?: string,
): MoveError => ({ code, moveId: move.moveId, message, ...(ruleId ? { ruleId } : {}) });

export const nodeOf = (doc: ArchitectureDoc, id: string | undefined): NodeSpec | undefined =>
  doc.nodes.find((n) => n.id === id);

export const replaceNode = (doc: ArchitectureDoc, next: NodeSpec): ArchitectureDoc => ({
  ...doc,
  nodes: doc.nodes.map((n) => (n.id === next.id ? next : n)),
});

/** A load balancer that users now reach themselves. */
export const exposed = (node: NodeSpec): NodeSpec =>
  node.type === 'loadBalancer' && node.config['scheme'] === 'internal'
    ? { ...node, config: { ...node.config, scheme: 'internetFacing', publicIPv4Count: 2 } }
    : node;

/** `base`, or the first free `base_n`. */
export function freeNodeId(doc: ArchitectureDoc, base: string): string {
  const taken = new Set(doc.nodes.map((n) => n.id));
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
  return id;
}

/** Adds edges in order, each with a newly generated ID that no other edge uses. */
export function addEdges(
  edges: readonly EdgeSpec[],
  added: readonly Omit<EdgeSpec, 'id'>[],
): EdgeSpec[] {
  const all = [...edges];
  const taken = new Set(edges.map((e) => e.id));
  for (const edge of added) {
    const id = edgeId(edge.source, edge.target, taken);
    taken.add(id);
    all.push({ ...edge, id });
  }
  return all;
}

export function without(doc: ArchitectureDoc, nodeId: string): ArchitectureDoc {
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => n.id !== nodeId),
    ...(doc.groups
      ? {
          groups: doc.groups.map((g) => ({
            ...g,
            nodeIds: g.nodeIds.filter((id) => id !== nodeId),
          })),
        }
      : {}),
    layout: omit(doc.layout, nodeId),
  };
}

export function between(
  doc: ArchitectureDoc,
  a: string,
  b: string,
  share: number,
): { x: number; y: number } {
  const from = doc.layout[a] ?? { x: 0, y: 0 };
  const to = doc.layout[b] ?? from;
  return {
    x: Math.round(from.x + (to.x - from.x) * share),
    y: Math.round(from.y + (to.y - from.y) * share),
  };
}
