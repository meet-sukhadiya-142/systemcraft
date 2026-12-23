import { edgeId } from '@systemcraft/domain';

/** A node slug (`^[a-z][a-z0-9_-]{0,39}$`) from a family ID, unique among `taken`. */
export function nodeId(family: string, taken: ReadonlySet<string>): string {
  const base =
    family
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .replace(/^[^a-z]+/, '')
      .slice(0, 32) || 'node';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export { edgeId };
