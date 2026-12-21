import type {
  CatalogFamily,
  CatalogResponse,
  CatalogVariant,
  CapacityEntry,
  LatencyEntry,
} from '@systemcraft/domain';

// E2-D1-04 palette model: families in catalog order (A§5.2), each expanding into its capability levels. Only selectable
// P0 and P0-lite variants are draggable, plus `fixture: true` stub entries until they are delivered (CONTRACTS §3.2
// "Fixture entries"); everything else is listed under "More (catalog only)" and cannot be dragged.

export type CapabilityLevel = CatalogVariant['capabilityLevel'];

export const CAPABILITY_LEVELS: Record<CapabilityLevel, string> = {
  CL0: 'Basic',
  CL1: 'Standard',
  CL2: 'Advanced',
  CL3: 'Global',
};

const LEVEL_ORDER: CapabilityLevel[] = ['CL0', 'CL1', 'CL2', 'CL3'];

export function isDraggable(variant: CatalogVariant): boolean {
  return (
    (variant.selectable || variant.fixture === true) &&
    (variant.priority === 'P0' || variant.priority === 'P0-lite')
  );
}

/** The filter box and ⌘K search match the label, the family and the variant ID. */
export function matchesQuery(
  variant: CatalogVariant,
  family: CatalogFamily | undefined,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return true;
  }
  return [variant.label, variant.id, variant.family, family?.label ?? ''].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

export type PaletteLevel = { level: CapabilityLevel; label: string; variants: CatalogVariant[] };
export type PaletteFamily = { family: CatalogFamily; levels: PaletteLevel[] };
export type PaletteGroup = { group: string; families: PaletteFamily[] };
export type CatalogOnlyItem = { variant: CatalogVariant; family: CatalogFamily | undefined };
export type PaletteModel = { groups: PaletteGroup[]; more: CatalogOnlyItem[] };

function familyOrder(catalog: CatalogResponse): CatalogFamily[] {
  const ordered = [...catalog.families].sort((a, b) => a.order - b.order);
  const known = new Set(ordered.map((family) => family.id));
  // A variant whose family is missing from `families` still appears, after the known ones.
  for (const variant of catalog.variants) {
    if (!known.has(variant.family)) {
      known.add(variant.family);
      ordered.push({
        id: variant.family,
        label: variant.family,
        group: 'Other',
        order: Number.MAX_SAFE_INTEGER,
      });
    }
  }
  return ordered;
}

export function buildPalette(catalog: CatalogResponse, query = ''): PaletteModel {
  const groups: PaletteGroup[] = [];
  const more: CatalogOnlyItem[] = [];
  for (const family of familyOrder(catalog)) {
    const variants = catalog.variants.filter(
      (variant) => variant.family === family.id && matchesQuery(variant, family, query),
    );
    const draggable = variants.filter(isDraggable);
    for (const variant of variants) {
      if (!isDraggable(variant)) {
        more.push({ variant, family });
      }
    }
    if (draggable.length === 0) {
      continue;
    }
    const levels = LEVEL_ORDER.flatMap((level) => {
      const atLevel = draggable.filter((variant) => variant.capabilityLevel === level);
      return atLevel.length === 0
        ? []
        : [{ level, label: CAPABILITY_LEVELS[level], variants: atLevel }];
    });
    let group = groups.find((entry) => entry.group === family.group);
    if (group === undefined) {
      group = { group: family.group, families: [] };
      groups.push(group);
    }
    group.families.push({ family, levels });
  }
  return { groups, more };
}

/** The default tier's per-instance capacity, e.g. "500 requests/s", when the capacity registry has one. */
export function capacityText(
  variant: CatalogVariant,
  entries: readonly CapacityEntry[],
): string | null {
  const entry =
    entries.find((item) => item.variant === variant.id && item.tier === variant.defaultTier) ??
    entries.find((item) => item.variant === variant.id && item.tier === undefined);
  return entry?.value === undefined ? null : `${entry.value.toLocaleString('en-US')} ${entry.unit}`;
}

/** The chart's unloaded latency L₀ for the default tier, else the variant's fixed latency L_f. */
export function latencyText(variant: CatalogVariant, entries: readonly LatencyEntry[]): string {
  const entry =
    entries.find((item) => item.variant === variant.id && item.tier === variant.defaultTier) ??
    entries.find((item) => item.variant === variant.id && item.tier === undefined);
  return entry?.baseMs !== undefined
    ? `${entry.baseMs} ms base`
    : `${variant.latency.lfMs} ms fixed`;
}
