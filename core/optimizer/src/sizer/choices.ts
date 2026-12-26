import {
  type ArchitectureDoc,
  type Bundles,
  isOutside,
  type NodeSpec,
  type SearchLock,
  type SizingChoice,
  type SizingValues,
  type VariantDef,
} from '@systemcraft/domain';

// The finite sizing choices of a design (A§9.8 step 1): catalog tiers × counts within catalog ranges, under locks.

type CountField = 'replicas' | 'shards';

/** One tier and its legal counts, ascending. A tier-only node has one empty count. */
export interface Ladder {
  tier?: string;
  counts: number[];
}
export interface NodeChoices {
  nodeId: string;
  field: CountField | null;
  ladders: Ladder[];
}

export const variantOf = (node: NodeSpec, bundles: Bundles): VariantDef | undefined =>
  bundles.catalog.variants.find((v) => v.id === node.variant);

/** The config key each countable archetype scales by; `replicas` means read replicas on stores and brokers on MSK. */
function countKey(
  variant: VariantDef,
): { field: CountField; key: string; min: number; max: number } | null {
  const properties = (variant.configSchema as { properties?: Record<string, unknown> }).properties;
  const pick = (field: CountField, key: string) => {
    const p = properties?.[key] as { minimum?: number; maximum?: number } | undefined;
    return typeof p?.minimum === 'number' && typeof p.maximum === 'number'
      ? { field, key, min: p.minimum, max: p.maximum }
      : null;
  };
  switch (variant.archetype) {
    case 'pool.instances':
      return pick('replicas', 'replicas');
    case 'store.primaryReplica':
      return pick('replicas', 'readReplicas');
    case 'cache.distributed':
      return pick('shards', 'shards');
    case 'buffer.stream':
      return pick('shards', 'shards') ?? pick('replicas', 'brokers');
    default:
      return null;
  }
}

/** The node's current sizing, with catalog defaults filled in. */
export function currentSizing(node: NodeSpec, bundles: Bundles): SizingValues {
  const variant = variantOf(node, bundles);
  if (!variant) return {};
  const tier = node.tier ?? variant.defaultTier;
  const count = countKey(variant);
  const values: SizingValues = tier === undefined ? {} : { tier };
  if (count) {
    const scaled =
      variant.archetype === 'pool.instances' ? node.policies?.autoscaling?.max : undefined;
    const value = scaled ?? node.config[count.key] ?? variant.defaults[count.key];
    values[count.field] = typeof value === 'number' ? value : count.min;
  }
  return values;
}

/** Sets sizes only, leaving every other setting alone. An autoscaled pool scales by its maximum (A§9.2). */
export function applySizing(
  doc: ArchitectureDoc,
  sizing: readonly SizingChoice[],
  bundles: Bundles,
): ArchitectureDoc {
  const byId = new Map(sizing.map((choice) => [choice.nodeId, choice]));
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const choice = byId.get(node.id);
      const variant = variantOf(node, bundles);
      if (!choice || !variant) return node;
      const now = currentSizing(node, bundles);
      const next: NodeSpec = { ...node, config: { ...node.config } };
      if (choice.tier !== undefined && choice.tier !== now.tier) next.tier = choice.tier;
      const count = countKey(variant);
      const wanted = count ? choice[count.field] : undefined;
      if (count && wanted !== undefined && wanted !== now[count.field]) {
        const scaling = node.policies?.autoscaling;
        if (scaling && variant.archetype === 'pool.instances') {
          next.policies = {
            ...node.policies,
            autoscaling: { ...scaling, min: Math.min(scaling.min, wanted), max: wanted },
          };
        } else {
          next.config[count.key] = wanted;
        }
      }
      if (choice.partitions !== undefined) next.config['partitions'] = choice.partitions;
      if (choice.consumers !== undefined) next.config['consumersPerReplica'] = choice.consumers;
      return next;
    }),
  };
}

/** The nodes whose size differs between two copies of one topology. */
export function sizingDiff(
  before: ArchitectureDoc,
  after: ArchitectureDoc,
  bundles: Bundles,
): SizingChoice[] {
  const old = new Map(before.nodes.map((n) => [n.id, currentSizing(n, bundles)]));
  return after.nodes.flatMap((node) => {
    const was = old.get(node.id);
    const now = currentSizing(node, bundles);
    const changed =
      was && (was.tier !== now.tier || was.replicas !== now.replicas || was.shards !== now.shards);
    return changed ? [{ nodeId: node.id, ...now }] : [];
  });
}

const range = (min: number, max: number): number[] =>
  Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** Every sizable node in document order. A locked tier or count keeps its current value. */
export function sizingChoices(
  doc: ArchitectureDoc,
  bundles: Bundles,
  locks: readonly SearchLock[],
): NodeChoices[] {
  const locked = new Set(locks.map((l) => `${l.nodeId}:${l.what}`));
  return doc.nodes.flatMap((node) => {
    const variant = variantOf(node, bundles);
    // A provider's capacity is the provider's own limit: buying more of it is not an option.
    if (!variant || isOutside(node)) return [];
    const now = currentSizing(node, bundles);
    const count = countKey(variant);
    const tiers = locked.has(`${node.id}:tier`)
      ? []
      : bundles.catalog.tiers.filter((t) => t.variant === variant.id).map((t) => t.id);
    const autoMin =
      variant.archetype === 'pool.instances' ? (node.policies?.autoscaling?.min ?? 0) : 0;
    const fixed = count ? now[count.field] : undefined;
    const counts =
      count === null
        ? [0]
        : locked.has(`${node.id}:count`)
          ? [fixed ?? count.min]
          : range(Math.max(count.min, autoMin), Math.max(count.max, autoMin));
    const ladders: Ladder[] =
      tiers.length > 0
        ? tiers.map((tier) => ({ tier, counts }))
        : [{ ...(now.tier === undefined ? {} : { tier: now.tier }), counts }];
    if (ladders.length === 1 && counts.length === 1) return [];
    return [{ nodeId: node.id, field: count?.field ?? null, ladders }];
  });
}

/** Explicit choices (`SearchSpace.sizing`) in ladder form. */
export function laddersOf(
  doc: ArchitectureDoc,
  sizing: readonly { nodeId: string; choices: readonly SizingValues[] }[],
  bundles: Bundles,
): NodeChoices[] {
  return sizing.map(({ nodeId, choices }) => {
    const node = doc.nodes.find((n) => n.id === nodeId);
    const variant = node && variantOf(node, bundles);
    const field = (variant && countKey(variant)?.field) ?? null;
    const byTier = new Map<string | undefined, number[]>();
    for (const choice of choices) {
      const counts = byTier.get(choice.tier) ?? [];
      counts.push(field ? (choice[field] ?? 0) : 0);
      byTier.set(choice.tier, counts);
    }
    return {
      nodeId,
      field,
      ladders: [...byTier].map(([tier, counts]) => ({
        ...(tier === undefined ? {} : { tier }),
        counts: [...new Set(counts)].sort((a, b) => a - b),
      })),
    };
  });
}

export function choiceAt(node: NodeChoices, ladder: number, index: number): SizingChoice {
  const step = node.ladders[ladder];
  return {
    nodeId: node.nodeId,
    ...(step?.tier === undefined ? {} : { tier: step.tier }),
    ...(node.field === null ? {} : { [node.field]: step?.counts[index] ?? 0 }),
  };
}
