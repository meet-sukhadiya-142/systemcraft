import { resolveEdgeRule } from '@systemcraft/catalog';
import type {
  CatalogResponse,
  EdgeMode,
  NodeSpec,
  PalettePrice,
  TierDef,
} from '@systemcraft/domain';
import { usdBrief } from '@/shared/format';

export type CatalogVariant = CatalogResponse['variants'][number];
export type Family = CatalogResponse['families'][number];

/** Lookups the editor needs on every render, built once per catalog digest. */
export interface CatalogIndex {
  raw: CatalogResponse;
  variants: Map<string, CatalogVariant>;
  families: Map<string, Family>;
  tiersByVariant: Map<string, TierDef[]>;
  prices: Map<string, PalettePrice>;
  /** Families in palette order, grouped by their palette group. */
  groups: { group: string; families: { family: Family; variants: CatalogVariant[] }[] }[];
}

export function indexCatalog(raw: CatalogResponse): CatalogIndex {
  const variants = new Map(raw.variants.map((v) => [v.id, v]));
  // D-47: nodes saved with a retired variant show their replacement; the engine reads them the same way.
  for (const alias of raw.variantAliases) {
    const target = variants.get(alias.to);
    if (target && !variants.has(alias.from)) variants.set(alias.from, target);
  }
  const families = new Map(raw.families.map((f) => [f.id, f]));
  const tiersByVariant = new Map<string, TierDef[]>();
  for (const tier of raw.tiers) {
    const list = tiersByVariant.get(tier.variant) ?? [];
    list.push(tier);
    tiersByVariant.set(tier.variant, list);
  }
  const prices = new Map(raw.palettePrices.map((p) => [p.variant, p]));
  const sorted = [...raw.families].sort((a, b) => a.order - b.order);
  const groups: CatalogIndex['groups'] = [];
  for (const family of sorted) {
    let group = groups.find((g) => g.group === family.group);
    if (!group) {
      group = { group: family.group, families: [] };
      groups.push(group);
    }
    group.families.push({ family, variants: raw.variants.filter((v) => v.family === family.id) });
  }
  return { raw, variants, families, tiersByVariant, prices, groups };
}

export interface EdgeCheck {
  ok: boolean;
  mode: EdgeMode;
  allowedModes: EdgeMode[];
  note?: string;
}

/** The shared first-match edge rule (V3): the canvas uses the same resolver as the engine. */
export function checkEdge(
  index: CatalogIndex,
  source: NodeSpec | undefined,
  target: NodeSpec | undefined,
  mode?: EdgeMode,
): EdgeCheck {
  const s = source && index.variants.get(source.variant);
  const t = target && index.variants.get(target.variant);
  if (!s || !t) return { ok: false, mode: mode ?? 'sync', allowedModes: [] };
  const result = resolveEdgeRule(
    index.raw.edgeRules,
    { id: s.id, role: s.role },
    { id: t.id, role: t.role },
    mode,
  );
  if (result.ok) {
    return {
      ok: true,
      mode: mode ?? result.defaultMode,
      allowedModes: [...result.rule.modes],
      note: result.rule.note,
    };
  }
  return {
    ok: false,
    mode: mode ?? result.allowedModes[0] ?? 'sync',
    allowedModes: result.allowedModes,
  };
}

/** The display price of a variant: monthly for fixed tiers, the usage basis otherwise. */
export function priceHint(index: CatalogIndex, variantId: string): string | null {
  const price = index.prices.get(variantId);
  if (!price) return null;
  if (price.monthlyMicroUsd !== null) {
    return `from ${usdBrief(price.monthlyMicroUsd)}/mo`;
  }
  return 'usage-priced';
}
