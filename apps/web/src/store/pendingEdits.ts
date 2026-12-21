import { applyPatches, enablePatches, type Patch } from 'immer';
import type { EdgeSpec, NodeSpec } from '@systemcraft/domain';
import type { DocMaps, Position } from './toDoc';

// DEV-2 §3 edit cycle: every edit is a list of Immer patches over the ID-keyed maps, stamped with its clientRev. A save
// acknowledges a prefix (rev ≤ R); a 409 rebases the rest onto the head by entity ID (step 5).

enablePatches();

export type PendingEntry = { rev: number; patches: Patch[] };

export type Conflict = {
  kind: 'node' | 'edge';
  id: string;
  label: string;
  message: string;
  /** The local copy, re-added by "Keep mine". */
  mine: NodeSpec | EdgeSpec | undefined;
  position?: Position;
};

const ENTITY_ROOTS = { nodesById: 'node', edgesById: 'edge' } as const;
const FIELD_ROOTS = ['workload', 'constraints', 'settings', 'meta'] as const;

/** Position-only edits never reach the preview worker (layout is excluded from the engine hash). */
export function isLayoutOnly(patches: readonly Patch[]): boolean {
  return patches.length > 0 && patches.every((patch) => patch.path[0] === 'layout');
}

function diffRecord(
  root: string,
  from: Readonly<Record<string, unknown>>,
  to: Readonly<Record<string, unknown>>,
  out: Patch[],
): void {
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (from[key] === to[key]) {
      continue;
    }
    if (!Object.hasOwn(to, key)) {
      out.push({ op: 'remove', path: [root, key] });
    } else {
      out.push({
        op: Object.hasOwn(from, key) ? 'replace' : 'add',
        path: [root, key],
        value: to[key],
      });
    }
  }
}

/**
 * Entity-level patches from one document to another, for undo and redo, which restore a snapshot but are saved like
 * any edit (a new clientRev). Paths still name entity IDs, so they rebase like ordinary edits.
 */
export function diffDoc(from: DocMaps, to: DocMaps): Patch[] {
  const out: Patch[] = [];
  diffRecord('nodesById', from.nodesById, to.nodesById, out);
  diffRecord('edgesById', from.edgesById, to.edgesById, out);
  diffRecord('layout', from.layout, to.layout, out);
  for (const root of FIELD_ROOTS) {
    if (from[root] !== to[root]) {
      diffRecord(
        root,
        from[root] as Record<string, unknown>,
        to[root] as Record<string, unknown>,
        out,
      );
    }
  }
  if (from.nodeOrder !== to.nodeOrder) {
    out.push({ op: 'replace', path: ['nodeOrder'], value: to.nodeOrder });
  }
  if (from.edgeOrder !== to.edgeOrder) {
    out.push({ op: 'replace', path: ['edgeOrder'], value: to.edgeOrder });
  }
  return out;
}

function mergeOrder(
  present: Record<string, unknown>,
  headOrder: readonly string[],
  localOrder: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of [...headOrder, ...localOrder, ...Object.keys(present)]) {
    if (!seen.has(id) && Object.hasOwn(present, id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export type RebaseResult = { doc: DocMaps; conflicts: Conflict[] };

/**
 * Applies pending edits, in revision order, onto the head document by entity ID (DEV-2 §3 step 5). A patch that names
 * a node or edge absent from the head (deleted remotely) is not applied and becomes a reported conflict, so a remote
 * delete or reorder can never redirect an edit to another entity. Order follows the head, then local additions.
 */
export function rebaseByIds(
  head: DocMaps,
  entries: readonly PendingEntry[],
  local: DocMaps,
): RebaseResult {
  let doc = head;
  const conflicts = new Map<string, Conflict>();

  const conflict = (kind: 'node' | 'edge', id: string, message?: string): void => {
    const key = `${kind}:${id}`;
    if (conflicts.has(key)) {
      return;
    }
    const mine = kind === 'node' ? local.nodesById[id] : local.edgesById[id];
    const label = kind === 'node' ? (local.nodesById[id]?.label ?? id) : id;
    const position = kind === 'node' ? local.layout[id] : undefined;
    conflicts.set(key, {
      kind,
      id,
      label,
      message: message ?? `Your change to ${label} conflicts: it was deleted in a newer version`,
      mine,
      ...(position === undefined ? {} : { position }),
    });
  };

  for (const entry of entries) {
    for (const patch of entry.patches) {
      const [root, id] = patch.path;
      if (root === 'nodeOrder' || root === 'edgeOrder') {
        continue;
      }
      if ((root === 'nodesById' || root === 'edgesById') && typeof id === 'string') {
        const kind = ENTITY_ROOTS[root];
        const exists = Object.hasOwn(doc[root], id);
        const keptLocally = Object.hasOwn(local[root], id);
        const wholeEntity = patch.path.length === 2;
        if (!exists && (!wholeEntity || patch.op === 'replace')) {
          // Edited here, deleted there. If the local document dropped it too, there is nothing to keep.
          if (keptLocally) {
            conflict(kind, id);
          }
          continue;
        }
        if (!exists && patch.op === 'remove') {
          continue;
        }
        if (wholeEntity && patch.op === 'add' && kind === 'edge') {
          const edge = patch.value as EdgeSpec;
          const missing = [edge.source, edge.target].find(
            (nodeId) => !Object.hasOwn(doc.nodesById, nodeId),
          );
          if (missing !== undefined) {
            conflict(
              'edge',
              id,
              `Your connection ${id} conflicts: ${missing} was deleted in a newer version`,
            );
            continue;
          }
        }
      }
      if (root === 'layout' && typeof id === 'string' && !Object.hasOwn(doc.nodesById, id)) {
        continue;
      }
      try {
        doc = applyPatches(doc, [patch]);
      } catch {
        if ((root === 'nodesById' || root === 'edgesById') && typeof id === 'string') {
          conflict(ENTITY_ROOTS[root], id);
        }
      }
    }
  }

  const nodeOrder = mergeOrder(doc.nodesById, head.nodeOrder, local.nodeOrder);
  const edgeOrder = mergeOrder(doc.edgesById, head.edgeOrder, local.edgeOrder);
  return { doc: { ...doc, nodeOrder, edgeOrder }, conflicts: [...conflicts.values()] };
}

/** Removes the patches about one entity (and a node's layout), after "Discard mine" or "Keep mine". */
export function dropEntityPatches(
  entries: readonly PendingEntry[],
  kind: 'node' | 'edge',
  id: string,
): PendingEntry[] {
  const root = kind === 'node' ? 'nodesById' : 'edgesById';
  return entries.map((entry) => ({
    rev: entry.rev,
    patches: entry.patches.filter(
      (patch) =>
        !(
          patch.path[1] === id &&
          (patch.path[0] === root || (kind === 'node' && patch.path[0] === 'layout'))
        ),
    ),
  }));
}
