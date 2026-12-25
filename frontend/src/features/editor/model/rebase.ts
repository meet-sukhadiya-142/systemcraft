import type { ArchitectureDoc, InputOrigins } from '@systemcraft/domain';
import { canonicalJson } from '@systemcraft/domain';
import { freeSpot } from '../canvas/placement';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { edgeId, nodeId } from './ids';
import { originsById, originsByPosition } from '@systemcraft/domain';

// Stale-parent rebase (EDT-07): replay my draft's changes since `base` onto the server head (`theirs`),
// entity by entity. My edits win field-for-field over untouched or concurrently edited entities; the
// one case a person must decide is an entity they edited that the other side deleted.

export interface Conflict {
  kind: 'node' | 'edge';
  id: string;
  label: string;
}

export type Resolution = 'keep' | 'discard';

export interface RebaseResult {
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;
  /** Edited here, deleted there. Non-empty only when no resolution was given. */
  conflicts: Conflict[];
}

const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Entity {
  id: string;
}

function mergeEntities<T extends Entity>(
  base: readonly T[],
  theirs: readonly T[],
  mine: readonly T[],
  kind: Conflict['kind'],
  label: (entity: T) => string,
  resolution: Resolution | undefined,
  conflicts: Conflict[],
  kept?: Set<string>,
  revive?: (entity: T) => boolean,
): T[] {
  const baseById = new Map(base.map((e) => [e.id, e]));
  const theirsById = new Map(theirs.map((e) => [e.id, e]));
  const mineById = new Map(mine.map((e) => [e.id, e]));
  const out: T[] = [];

  for (const their of theirs) {
    const before = baseById.get(their.id);
    const my = mineById.get(their.id);
    if (!my) {
      // Deleted here (it existed in base) → stays deleted; never seen here → their addition.
      if (!before) out.push(their);
      continue;
    }
    out.push(before && same(before, my) ? their : my);
  }

  for (const my of mine) {
    if (theirsById.has(my.id)) continue;
    const before = baseById.get(my.id);
    if (!before) {
      out.push(my);
      continue;
    }
    // In base, gone there, still here: unchanged → accept their delete (unless it hangs off something
    // the person chose to keep); edited → conflict.
    if (same(before, my)) {
      if (revive?.(my)) out.push(my);
      continue;
    }
    if (resolution === 'keep') {
      out.push(my);
      kept?.add(my.id);
    } else if (resolution === undefined) conflicts.push({ kind, id: my.id, label: label(my) });
  }
  return out;
}

/**
 * Both sides added a different component under the same new ID (each tab picks the next free slug, so
 * two people adding a cache both get `cache-2`). Mine moves to a fresh ID, with its connections, layout
 * and group membership, so the merge keeps both instead of mine silently replacing theirs. Identical
 * additions merge into one, as in any three-way merge; that also keeps a retried save idempotent.
 */
function rekeyCollisions(
  b: ArchitectureDoc,
  t: ArchitectureDoc,
  m: ArchitectureDoc,
): { doc: ArchitectureDoc; moved: string[] } {
  const inBase = new Set(b.nodes.map((n) => n.id));
  const theirsById = new Map(t.nodes.map((n) => [n.id, n]));
  const clashes = m.nodes.filter((n) => {
    const their = theirsById.get(n.id);
    return !inBase.has(n.id) && their !== undefined && !same(their, n);
  });
  if (clashes.length === 0) return { doc: m, moved: [] };

  const takenNodes = new Set([...b.nodes, ...t.nodes, ...m.nodes].map((n) => n.id));
  const renamed = new Map<string, string>();
  for (const node of clashes) {
    const fresh = nodeId(node.id.replace(/-\d+$/, ''), takenNodes);
    takenNodes.add(fresh);
    renamed.set(node.id, fresh);
  }
  const to = (id: string) => renamed.get(id) ?? id;
  const out = clone(m);
  for (const node of out.nodes) node.id = to(node.id);
  const takenEdges = new Set([...b.edges, ...t.edges, ...m.edges].map((e) => e.id));
  for (const edge of out.edges) {
    if (!renamed.has(edge.source) && !renamed.has(edge.target)) continue;
    edge.source = to(edge.source);
    edge.target = to(edge.target);
    edge.id = edgeId(edge.source, edge.target, takenEdges);
    takenEdges.add(edge.id);
  }
  out.layout = Object.fromEntries(Object.entries(m.layout).map(([id, at]) => [to(id), at]));
  for (const group of out.groups ?? []) group.nodeIds = group.nodeIds.map(to);
  return { doc: out, moved: [...renamed.values()] };
}

function mergeRecord<V>(
  base: Readonly<Record<string, V>>,
  theirs: Readonly<Record<string, V>>,
  mine: Readonly<Record<string, V>>,
): Record<string, V> {
  const out: Record<string, V> = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    const changed = !same(base[key], mine[key]);
    if (!changed) continue;
    if (key in mine) out[key] = mine[key] as V;
    else delete out[key];
  }
  return out;
}

export function rebase(
  base: { doc: ArchitectureDoc; inputOrigins: InputOrigins },
  theirs: { doc: ArchitectureDoc; inputOrigins: InputOrigins },
  mine: { doc: ArchitectureDoc; inputOrigins: InputOrigins },
  resolution?: Resolution,
): RebaseResult {
  const conflicts: Conflict[] = [];
  const kept = new Set<string>();
  const b = base.doc;
  const t = theirs.doc;
  const { doc: m, moved } = rekeyCollisions(b, t, mine.doc);

  const nodes = mergeEntities(
    b.nodes,
    t.nodes,
    m.nodes,
    'node',
    (n) => n.label,
    resolution,
    conflicts,
    kept,
  );
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = mergeEntities(
    b.edges,
    t.edges,
    m.edges,
    'edge',
    (e) => `${e.source} → ${e.target}`,
    resolution,
    conflicts,
    undefined,
    // Keeping a component the other side deleted brings back the connections that went with it.
    (e) => kept.has(e.source) || kept.has(e.target),
  ).filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));

  const layout = Object.fromEntries(
    Object.entries(mergeRecord(b.layout, t.layout, m.layout)).filter(([id]) => nodeIds.has(id)),
  );
  for (const node of nodes)
    layout[node.id] ??= m.layout[node.id] ?? t.layout[node.id] ?? { x: 0, y: 0 };
  // Both sides usually placed their new component in the same free slot; keep mine visible beside theirs.
  for (const id of moved) {
    const at = layout[id];
    if (!at) continue;
    const others = Object.entries(layout)
      .filter(([other]) => other !== id)
      .map(([, p]) => ({ ...p, width: NODE_WIDTH, height: NODE_HEIGHT }));
    layout[id] = freeSpot({ x: at.x + NODE_WIDTH / 2, y: at.y + NODE_HEIGHT / 2 }, others);
  }

  const groups = mergeEntities(
    b.groups ?? [],
    t.groups ?? [],
    m.groups ?? [],
    'node',
    (g) => g.label,
    'discard',
    [],
  ).map((g) => ({ ...g, nodeIds: g.nodeIds.filter((id) => nodeIds.has(id)) }));

  const doc: ArchitectureDoc = clone({
    ...t,
    name: same(b.name, m.name) ? t.name : m.name,
    nodes,
    edges,
    workload: mergeRecord(b.workload, t.workload, m.workload) as ArchitectureDoc['workload'],
    constraints: mergeRecord(
      b.constraints,
      t.constraints,
      m.constraints,
    ) as ArchitectureDoc['constraints'],
    settings: mergeRecord(b.settings, t.settings, m.settings) as ArchitectureDoc['settings'],
    layout,
  });
  if (groups.length > 0) doc.groups = groups;
  else delete doc.groups;

  const inputOrigins = originsByPosition(
    doc,
    mergeRecord(
      originsById(b, base.inputOrigins),
      originsById(t, theirs.inputOrigins),
      originsById(m, mine.inputOrigins),
    ),
  );
  return { doc, inputOrigins, conflicts };
}
