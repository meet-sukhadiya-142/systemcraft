import type { ArchitectureDoc, InputOrigins } from '@systemcraft/domain';
import { canonicalJson } from '@systemcraft/domain';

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
  const m = mine.doc;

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

  const inputOrigins = mergeRecord(base.inputOrigins, theirs.inputOrigins, mine.inputOrigins);
  return { doc, inputOrigins, conflicts };
}
