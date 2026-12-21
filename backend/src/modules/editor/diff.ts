import type { ArchitectureDoc, DiffField, DiffSection, VersionDiff } from '@systemcraft/domain';
import { canonicalJson } from '../../core/hash.js';

// CONTRACTS §5.5: nodes and edges are matched by ID; layout (UI metadata) is excluded. Field paths are JSON Pointers
// relative to the element or section, objects are compared field by field and arrays as a whole.

type Json = unknown;

function isPlainObject(value: Json): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function sameValue(a: Json, b: Json): boolean {
  return canonicalJson(a ?? null) === canonicalJson(b ?? null);
}

export function fieldDiff(from: Json, to: Json, prefix = ''): DiffField[] {
  if (isPlainObject(from) && isPlainObject(to)) {
    const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])].sort();
    return keys.flatMap((key) => fieldDiff(from[key], to[key], `${prefix}/${escapeSegment(key)}`));
  }
  return sameValue(from, to) ? [] : [{ path: prefix, from: from ?? null, to: to ?? null }];
}

function sectionDiff<T extends { id: string }>(from: readonly T[], to: readonly T[]): DiffSection {
  const before = new Map(from.map((element) => [element.id, element]));
  const after = new Map(to.map((element) => [element.id, element]));
  const changed: DiffSection['changed'] = [];
  for (const [id, element] of after) {
    const previous = before.get(id);
    if (previous !== undefined) {
      const fields = fieldDiff(previous, element);
      if (fields.length > 0) {
        changed.push({ id, fields });
      }
    }
  }
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    changed,
  };
}

export function diffDocs(
  fromId: string,
  from: ArchitectureDoc,
  toId: string,
  to: ArchitectureDoc,
): VersionDiff {
  return {
    from: fromId,
    to: toId,
    nodes: sectionDiff(from.nodes, to.nodes),
    edges: sectionDiff(from.edges, to.edges),
    workload: fieldDiff(from.workload, to.workload),
    constraints: fieldDiff(from.constraints, to.constraints),
    settings: fieldDiff(from.settings, to.settings),
  };
}
