import type {
  ArchitectureDoc,
  Bundles,
  CapacityEntry,
  DeploymentDef,
  EdgeSpec,
  LatencyEntry,
  NodeSpec,
  TierDef,
  VariantDef,
} from '@systemcraft/domain';
import { assumptionNumber } from './assumptions.js';

// E1-D1-05 resolve (A§8.4): variant, tier, config with catalog defaults, deployment, registry entries, and every edge's
// effective fields, including `carries = auto` inference and the implied cache-aside (R-CA) backing edges.

export type ClassName = 'read' | 'write';
export const CLASSES: readonly ClassName[] = ['read', 'write'];

export type ResolvedNode = {
  id: string;
  spec: NodeSpec;
  variant: VariantDef;
  tier: TierDef | undefined;
  config: Record<string, unknown>;
  deployment: DeploymentDef | undefined;
  latency: LatencyEntry | undefined;
  capacity: CapacityEntry[];
};

export type ResolvedEdge = {
  /** The document's edge ID, or null for an implied cache-aside backing edge. */
  id: string | null;
  key: string;
  source: string;
  target: string;
  mode: 'sync' | 'async';
  carries: Record<ClassName, boolean>;
  routing: Partial<Record<ClassName, 'split' | 'fanout'>>;
  weight: number;
  share: Partial<Record<ClassName, number>>;
  callsPerRequest: number;
  attempts: number;
  classMap: EdgeSpec['classMap'];
  hopMs: number;
  payloadKB: number;
};

export type ResolvedGraph = {
  nodes: Map<string, ResolvedNode>;
  edges: ResolvedEdge[];
  out: Map<string, ResolvedEdge[]>;
  in: Map<string, ResolvedEdge[]>;
  /** Cache ID → the stores it backs (explicit cache → store read edges, else the R-CA store). */
  backing: Map<string, string[]>;
  /** Caches whose backing store was inferred by R-CA (I_CACHE_ASIDE). */
  impliedCaches: string[];
};

export const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' ? value : fallback;

const byKey = <T>(items: readonly T[], key: (item: T) => string): T[] =>
  [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

/** Registry lookup: (variant, tier) first, then the variant-level entry (CONTRACTS §3.2). */
export function latencyEntryOf(
  bundles: Bundles,
  variantId: string,
  tierId: string | undefined,
): LatencyEntry | undefined {
  const entries = bundles.catalog.latency.filter((entry) => entry.variant === variantId);
  return (
    entries.find((entry) => tierId !== undefined && entry.tier === tierId) ??
    entries.find((entry) => entry.tier === undefined)
  );
}

export function capacityValue(node: ResolvedNode, dimension: string): number | undefined {
  const entries = node.capacity.filter((entry) => entry.dimension === dimension);
  const tiered = entries.find((entry) => node.tier !== undefined && entry.tier === node.tier.id);
  return (tiered ?? entries.find((entry) => entry.tier === undefined))?.value;
}

function resolveNode(spec: NodeSpec, variant: VariantDef, bundles: Bundles): ResolvedNode {
  const tierId = spec.tier ?? variant.defaultTier;
  const tier = bundles.catalog.tiers.find(
    (candidate) => candidate.variant === variant.id && candidate.id === tierId,
  );
  const config = { ...variant.defaults, ...spec.config };
  const deployment = variant.deployments?.find(
    (candidate) => candidate.deployment === config['deployment'],
  );
  return {
    id: spec.id,
    spec,
    variant,
    tier,
    config,
    deployment,
    latency: latencyEntryOf(bundles, variant.id, tier?.id),
    capacity: bundles.catalog.capacity.filter((entry) => entry.variant === variant.id),
  };
}

/** A§8.4 expected attempts with independent failure probability p and n retries: 1 + p + … + pⁿ, as a loop. */
export function expectedAttempts(retry: EdgeSpec['retry']): number {
  if (retry === undefined) {
    return 1;
  }
  let attempts = 1;
  let term = 1;
  for (let i = 0; i < retry.maxRetries; i += 1) {
    term *= retry.failureRate;
    attempts += term;
  }
  return attempts;
}

const isCache = (node: ResolvedNode | undefined): boolean => node?.variant.role === 'cache';
const isStore = (node: ResolvedNode | undefined): boolean => node?.variant.role === 'store';
const writesThroughCache = (node: ResolvedNode): boolean =>
  node.config['writePolicy'] === 'write-through' || node.config['writePolicy'] === 'write-behind';

/**
 * Resolves a structurally valid document (validate() has passed V1–V4). Unknown variants are skipped so this can
 * also run inside validation before every rule has been checked.
 */
export function resolveGraph(doc: ArchitectureDoc, bundles: Bundles): ResolvedGraph {
  const variants = new Map(bundles.catalog.variants.map((variant) => [variant.id, variant]));
  const nodes = new Map<string, ResolvedNode>();
  for (const spec of byKey(doc.nodes, (node) => node.id)) {
    const variant = variants.get(spec.variant);
    if (variant !== undefined) {
      nodes.set(spec.id, resolveNode(spec, variant, bundles));
    }
  }
  const docEdges = byKey(doc.edges, (edge) => edge.id).filter(
    (edge) => nodes.has(edge.source) && nodes.has(edge.target) && edge.source !== edge.target,
  );
  const outgoing = (id: string) => docEdges.filter((edge) => edge.source === id);

  // Explicit backing: a cache's outgoing edges to stores. R-CA: a cache with no outgoing read edge, called by P that
  // also calls exactly one store S, has its misses routed to S (A§8.4).
  const backing = new Map<string, string[]>();
  const implied: { cache: string; store: string; caller: string }[] = [];
  for (const [id, node] of nodes) {
    if (!isCache(node)) {
      continue;
    }
    const explicit = outgoing(id)
      .filter((edge) => isStore(nodes.get(edge.target)) && edge.carries !== 'writes')
      .map((edge) => edge.target);
    if (explicit.length > 0) {
      backing.set(id, [...new Set(explicit)].sort());
      continue;
    }
    const callers = docEdges.filter((edge) => edge.target === id).map((edge) => edge.source);
    const stores = new Set<string>();
    const callerOf = new Map<string, string>();
    for (const caller of callers) {
      for (const edge of outgoing(caller)) {
        if (isStore(nodes.get(edge.target))) {
          stores.add(edge.target);
          callerOf.set(edge.target, caller);
        }
      }
    }
    if (stores.size === 1) {
      const [store] = [...stores];
      if (store !== undefined) {
        backing.set(id, [store]);
        implied.push({ cache: id, store, caller: callerOf.get(store) ?? '' });
      }
    }
  }
  const backedBy = (caller: string, store: string): boolean =>
    outgoing(caller).some(
      (edge) => isCache(nodes.get(edge.target)) && (backing.get(edge.target) ?? []).includes(store),
    );

  const hopDefault = assumptionNumber(bundles, 'edge.hopLatencyMs', 0);
  const edges: ResolvedEdge[] = docEdges.map((edge) => {
    const target = nodes.get(edge.target);
    const source = nodes.get(edge.source);
    let carries: Record<ClassName, boolean>;
    if (edge.carries === 'reads') {
      carries = { read: true, write: false };
    } else if (edge.carries === 'writes') {
      carries = { read: false, write: true };
    } else if (edge.carries === 'both') {
      carries = { read: true, write: true };
    } else if (target !== undefined && isCache(target)) {
      carries = { read: true, write: writesThroughCache(target) };
    } else if (
      target !== undefined &&
      (target.variant.role === 'buffer' || target.variant.role === 'fanout')
    ) {
      carries = { read: false, write: true };
    } else if (source !== undefined && isCache(source)) {
      // cache → store: misses, plus forwarded writes for write-through and write-behind (A§8.5).
      carries = { read: true, write: writesThroughCache(source) };
    } else if (target !== undefined && isStore(target) && backedBy(edge.source, edge.target)) {
      carries = { read: false, write: true };
    } else {
      carries = { read: true, write: true };
    }
    return {
      id: edge.id,
      key: edge.id,
      source: edge.source,
      target: edge.target,
      mode: edge.mode,
      carries,
      routing: edge.routing ?? {},
      weight: edge.weight ?? 1,
      share: edge.share ?? {},
      callsPerRequest: edge.callsPerRequest ?? 1,
      attempts: edge.mode === 'sync' ? expectedAttempts(edge.retry) : 1,
      classMap: edge.classMap,
      hopMs: edge.hopLatencyMs ?? hopDefault,
      payloadKB: edge.payloadKB ?? doc.workload.payloadKB,
    };
  });
  for (const { cache, store } of implied) {
    edges.push({
      id: null,
      key: `${cache}\u0000${store}`,
      source: cache,
      target: store,
      mode: 'sync',
      carries: { read: true, write: false },
      routing: {},
      weight: 1,
      share: {},
      callsPerRequest: 1,
      attempts: 1,
      classMap: undefined,
      hopMs: hopDefault,
      payloadKB: doc.workload.payloadKB,
    });
  }
  const out = new Map<string, ResolvedEdge[]>();
  const inbound = new Map<string, ResolvedEdge[]>();
  for (const id of nodes.keys()) {
    out.set(id, []);
    inbound.set(id, []);
  }
  for (const edge of edges) {
    out.get(edge.source)?.push(edge);
    inbound.get(edge.target)?.push(edge);
  }
  return {
    nodes,
    edges,
    out,
    in: inbound,
    backing,
    impliedCaches: implied.map((entry) => entry.cache).sort(),
  };
}
