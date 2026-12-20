import type { Bundles } from '@systemcraft/domain';

/** A numeric default from the pinned assumptions bundle (A§8.13), or `fallback` when the bundle lacks it. */
export function assumptionNumber(bundles: Bundles, key: string, fallback: number): number {
  const entry = bundles.assumptions.entries.find((candidate) => candidate.key === key);
  return typeof entry?.value === 'number' ? entry.value : fallback;
}
