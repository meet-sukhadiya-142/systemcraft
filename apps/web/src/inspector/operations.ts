import { edgeId, sanitiseLabel, type EdgeSpec, type NodeSpec } from '@systemcraft/domain';
import type { Draft } from 'immer';
import { edit, getProjectState } from '../store/projectStore';

// Inspector edits: one committed value is one store edit (one undo step, one clientRev).

/** Sets (or, with undefined, removes) a config value at a path inside node.config. */
export function setConfigValue(nodeId: string, path: readonly string[], value: unknown): boolean {
  return edit((draft) => {
    const node = draft.nodesById[nodeId];
    if (node === undefined || path.length === 0) {
      return;
    }
    let target: Record<string, unknown> = node.config;
    for (const key of path.slice(0, -1)) {
      const next = target[key];
      if (typeof next !== 'object' || next === null || Array.isArray(next)) {
        if (value === undefined) return;
        target[key] = {};
      }
      target = target[key] as Record<string, unknown>;
    }
    const last = path[path.length - 1] as string;
    if (value === undefined) {
      delete target[last];
    } else {
      target[last] = value;
    }
  });
}

export function setTier(nodeId: string, tier: string): boolean {
  return edit((draft) => {
    const node = draft.nodesById[nodeId];
    if (node !== undefined && node.tier !== tier) {
      node.tier = tier;
    }
  });
}

/** Labels enter the doc only through sanitiseLabel(); the caller has checked the result is a valid label. */
export function renameNode(nodeId: string, raw: string): boolean {
  const label = sanitiseLabel(raw);
  return edit((draft) => {
    const node = draft.nodesById[nodeId];
    if (node !== undefined && node.label !== label) {
      node.label = label;
    }
  });
}

export function updateEdge(id: string, change: (edge: Draft<EdgeSpec>) => void): boolean {
  return edit((draft) => {
    const edge = draft.edgesById[id];
    if (edge !== undefined) {
      change(edge);
    }
  });
}

/**
 * Reverse replaces the edge with a new one whose ID is edgeId(target, source, taken), in one undo step; an edge ID is
 * never edited in place (E2-D1-05). The new edge keeps the old one's settings and takes its place in the order.
 */
export function reverseEdge(id: string): string | null {
  const { doc } = getProjectState();
  const edge = doc.edgesById[id];
  if (edge === undefined) {
    return null;
  }
  const taken = new Set(doc.edgeOrder.filter((other) => other !== id));
  const reversedId = edgeId(edge.target, edge.source, taken);
  const reversed: EdgeSpec = { ...edge, id: reversedId, source: edge.target, target: edge.source };
  const done = edit(
    (draft) => {
      delete draft.edgesById[id];
      draft.edgesById[reversedId] = reversed;
      draft.edgeOrder = draft.edgeOrder.map((other) => (other === id ? reversedId : other));
    },
    { selection: { nodeIds: [], edgeIds: [reversedId] } },
  );
  return done ? reversedId : null;
}

export function nodeLabel(nodes: Readonly<Record<string, NodeSpec>>, id: string): string {
  return nodes[id]?.label ?? id;
}
