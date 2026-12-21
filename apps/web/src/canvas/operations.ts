import type { EdgeSpec } from '@systemcraft/domain';
import { edit, getProjectState, setSelection } from '../store/projectStore';
import type { Position } from '../store/toDoc';
import {
  newNodeSpec,
  nextFreePosition,
  planConnection,
  replicaControl,
  type CatalogIndex,
  type ConnectPlan,
} from './connect';

// Canvas edits, each one store edit (one undo step, one clientRev).

/** Drop or keyboard placement of a palette variant; returns the new node ID. */
export function addNode(
  catalog: CatalogIndex,
  variantId: string,
  position?: Position,
): string | null {
  const variant = catalog.variants.get(variantId);
  if (variant === undefined) {
    return null;
  }
  const doc = getProjectState().doc;
  const node = newNodeSpec(variant, catalog.families.get(variant.family), new Set(doc.nodeOrder));
  const at =
    position !== undefined && Number.isFinite(position.x) && Number.isFinite(position.y)
      ? position
      : nextFreePosition(doc);
  const added = edit(
    (draft) => {
      draft.nodesById[node.id] = node;
      draft.nodeOrder.push(node.id);
      draft.layout[node.id] = { x: Math.round(at.x), y: Math.round(at.y) };
    },
    { selection: { nodeIds: [node.id], edgeIds: [] } },
  );
  return added ? node.id : null;
}

export function connectNodes(catalog: CatalogIndex, source: string, target: string): ConnectPlan {
  const plan = planConnection(getProjectState().doc, catalog, source, target);
  if (plan.ok) {
    const { edge } = plan;
    edit(
      (draft) => {
        draft.edgesById[edge.id] = edge;
        draft.edgeOrder.push(edge.id);
      },
      { selection: { nodeIds: [], edgeIds: [edge.id] } },
    );
  }
  return plan;
}

/** Deleting nodes deletes their edges in the same undo step. */
export function deleteElements(nodeIds: readonly string[], edgeIds: readonly string[]): boolean {
  const nodes = new Set(nodeIds);
  const edges = new Set(edgeIds);
  return edit(
    (draft) => {
      for (const id of draft.edgeOrder) {
        const edge = draft.edgesById[id];
        if (edge !== undefined && (nodes.has(edge.source) || nodes.has(edge.target))) {
          edges.add(id);
        }
      }
      for (const id of edges) {
        delete draft.edgesById[id];
      }
      for (const id of nodes) {
        delete draft.nodesById[id];
        delete draft.layout[id];
      }
      draft.edgeOrder = draft.edgeOrder.filter((id) => !edges.has(id));
      draft.nodeOrder = draft.nodeOrder.filter((id) => !nodes.has(id));
    },
    { selection: { nodeIds: [], edgeIds: [] } },
  );
}

export function deleteSelection(): boolean {
  const { selection } = getProjectState();
  if (selection.nodeIds.length === 0 && selection.edgeIds.length === 0) {
    return false;
  }
  return deleteElements(selection.nodeIds, selection.edgeIds);
}

/** A drag, committed on drag end: one step, layout only, so the preview worker is never called. */
export function moveNodes(positions: Readonly<Record<string, Position>>): boolean {
  return edit((draft) => {
    for (const [id, position] of Object.entries(positions)) {
      if (
        draft.nodesById[id] === undefined ||
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.y)
      ) {
        continue;
      }
      const x = Math.round(position.x);
      const y = Math.round(position.y);
      const current = draft.layout[id];
      if (current === undefined || current.x !== x || current.y !== y) {
        draft.layout[id] = { x, y };
      }
    }
  });
}

/** `S` and `A` on the selected edges. */
export function setEdgeMode(edgeIds: readonly string[], mode: EdgeSpec['mode']): boolean {
  return edit((draft) => {
    for (const id of edgeIds) {
      const edge = draft.edgesById[id];
      if (edge !== undefined && edge.mode !== mode) {
        edge.mode = mode;
      }
    }
  });
}

/** ⌘D: copies of the selected nodes, offset, with new slugs; the copies become the selection. */
export function duplicateSelection(catalog: CatalogIndex): boolean {
  const { selection, doc } = getProjectState();
  const taken = new Set(doc.nodeOrder);
  const copies: { id: string; from: string }[] = [];
  for (const id of selection.nodeIds) {
    const node = doc.nodesById[id];
    const variant = node && catalog.variants.get(node.variant);
    if (node === undefined || variant === undefined) {
      continue;
    }
    const copyId = newNodeSpec(variant, catalog.families.get(variant.family), taken).id;
    taken.add(copyId);
    copies.push({ id: copyId, from: id });
  }
  if (copies.length === 0) {
    return false;
  }
  return edit(
    (draft) => {
      for (const { id, from } of copies) {
        const source = doc.nodesById[from];
        if (source === undefined) continue;
        draft.nodesById[id] = { ...structuredClone(source), id };
        draft.nodeOrder.push(id);
        const at = doc.layout[from] ?? nextFreePosition(doc);
        draft.layout[id] = { x: at.x + 40, y: at.y + 40 };
      }
    },
    { selection: { nodeIds: copies.map((copy) => copy.id), edgeIds: [] } },
  );
}

/** Inline −/+ replicas on a node, within the schema's bounds. */
export function changeReplicas(catalog: CatalogIndex, nodeId: string, delta: number): boolean {
  const node = getProjectState().doc.nodesById[nodeId];
  const control = node && replicaControl(node, catalog.variants.get(node.variant));
  if (node === undefined || control === null || control === undefined) {
    return false;
  }
  const next = Math.min(control.max, Math.max(control.min, control.value + delta));
  if (next === control.value) {
    return false;
  }
  return edit((draft) => {
    const target = draft.nodesById[nodeId];
    if (target !== undefined) {
      target.config.replicas = next;
    }
  });
}

export function selectOnly(selection: { nodeIds?: string[]; edgeIds?: string[] }): void {
  setSelection({ nodeIds: selection.nodeIds ?? [], edgeIds: selection.edgeIds ?? [] });
}
