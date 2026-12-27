import type { ArchitectureDoc } from '@systemcraft/domain';
import type { CatalogIndex } from './catalog';

// Which parts of a design an assumption is about, so hovering it can highlight them on the canvas. The key's
// first segment names the family it belongs to (`rdbms.readsPerVcpu`, `cache.memoryWarnShare`); a few keys
// concern every connection or the whole design.

export interface AssumptionTargets {
  nodeIds: string[];
  edgeIds: string[];
  /** What the assumption is about, for the line under it. */
  scope: 'components' | 'connections' | 'design';
}

type Match = (variantId: string, family: string) => boolean;

const byFamily =
  (...families: string[]): Match =>
  (_variant, family) =>
    families.includes(family);
const byVariant =
  (id: string): Match =>
  (variant) =>
    variant === id;

const COMPONENT_PREFIXES: Record<string, Match> = {
  compute: byFamily('compute'),
  autoscaling: byFamily('compute', 'worker'),
  rdbms: byFamily('rdbms'),
  aurora: (variant) => variant.includes('aurora'),
  cache: byFamily('cache'),
  cdn: byFamily('cdn'),
  function: byFamily('serverless'),
  queue: byFamily('queue'),
  loadBalancer: byVariant('loadBalancer.alb'),
  nlb: byVariant('loadBalancer.nlb'),
  dynamodb: byVariant('nosql.dynamodb'),
  dns: byFamily('dns'),
};

export function assumptionTargets(
  key: string,
  doc: ArchitectureDoc,
  index: CatalogIndex,
): AssumptionTargets {
  const prefix = key.split('.')[0] ?? '';
  if (prefix === 'edge') {
    return { nodeIds: [], edgeIds: doc.edges.map((e) => e.id), scope: 'connections' };
  }
  const match = COMPONENT_PREFIXES[prefix];
  if (!match) return { nodeIds: [], edgeIds: [], scope: 'design' };
  const nodeIds = doc.nodes
    .filter((n) => match(n.variant, index.variants.get(n.variant)?.family ?? n.type))
    .map((n) => n.id);
  return { nodeIds, edgeIds: [], scope: 'components' };
}
