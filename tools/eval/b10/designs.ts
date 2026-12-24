import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import type { ArchitectureDoc, Bundles, DeclaredSpace, SizingValues } from '@systemcraft/domain';
import { inputHashOf, canonicalise } from '@systemcraft/engine';

// The oracle's own designs. Every topology is written out here by hand instead of being produced by the optimizer's
// moves, so a wrong rewrite shows up as a difference.

export type Topology = 'cache' | 'alb';

export interface Pool {
  id: string;
  tiers: string[];
  counts: number[];
}

/** One search problem, small enough to try every combination. */
export interface SearchCase {
  id: string;
  title: string;
  rps: number;
  readShare: number;
  latencyMs: number;
  budgetUsd: number;
  /** Fargate pools called in series. */
  pools: Pool[];
  /** Mean Lambda duration; the pools become functions and `store.tiers` is the only choice. */
  functionMs?: number;
  store?: { tiers: string[] } | null;
  /** Alternatives to the baseline, one switch each in this order. */
  switches: Topology[];
  /** Price IDs removed from the snapshot. */
  unpriced?: string[];
}

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('The default bundles do not load');

export function bundlesFor(c: SearchCase): Bundles {
  if (!loaded.ok) throw new Error('unreachable');
  const missing = new Set(c.unpriced ?? []);
  if (missing.size === 0) return loaded.bundles;
  const { pricing } = loaded.bundles;
  return {
    ...loaded.bundles,
    pricing: { ...pricing, prices: pricing.prices.filter((p) => !missing.has(p.priceId)) },
  };
}

type Node = ArchitectureDoc['nodes'][number];
type Edge = ArchitectureDoc['edges'][number];

const link = (source: string, target: string, carries: Edge['carries'] = 'both'): Edge => ({
  id: `${source}__${target}`,
  source,
  target,
  mode: 'sync',
  carries,
});

/** The design with the given alternatives applied and every size at its first choice. */
export function design(c: SearchCase, on: readonly Topology[]): ArchitectureDoc {
  const nodes: Node[] = [
    { id: 'client', type: 'client', variant: 'client.partner', label: 'Clients', config: {} },
  ];
  const edges: Edge[] = [];
  let last = 'client';
  const append = (node: Node) => {
    nodes.push(node);
    edges.push(link(last, node.id));
    last = node.id;
  };
  if (c.switches.includes('alb')) {
    if (!on.includes('alb'))
      append({
        id: 'gw',
        type: 'apiGateway',
        variant: 'apiGateway.http',
        label: 'Gateway',
        config: {},
      });
    append({
      id: 'lb',
      type: 'loadBalancer',
      variant: 'loadBalancer.alb',
      label: 'Load balancer',
      tier: 'lb.medium',
      config: { scheme: 'internetFacing', publicIPv4Count: 2 },
    });
  }
  for (const pool of c.pools)
    append(
      c.functionMs === undefined
        ? {
            id: pool.id,
            type: 'compute',
            variant: 'compute.fargate',
            label: pool.id,
            tier: pool.tiers[0]!,
            config: { replicas: pool.counts[0]! },
          }
        : {
            id: pool.id,
            type: 'serverless',
            variant: 'serverless.lambda',
            label: pool.id,
            config: { memoryMB: 512, durationMs: c.functionMs },
          },
    );
  if (c.store) {
    nodes.push({
      id: 'db',
      type: 'rdbms',
      variant: 'rdbms.postgres',
      label: 'Database',
      tier: c.store.tiers[0]!,
      config: { deployment: 'singleAz', storageGB: 100 },
    });
    if (on.includes('cache')) {
      nodes.push({
        id: 'cache',
        type: 'cache',
        variant: 'cache.redis',
        label: 'Cache',
        tier: 'cache.medium',
        config: { shards: 1, replicasPerShard: 1, hitRatio: 0.75, writePolicy: 'invalidate' },
      });
      edges.push(
        link(last, 'cache', 'reads'),
        link('cache', 'db', 'reads'),
        link(last, 'db', 'writes'),
      );
    } else edges.push(link(last, 'db'));
  }
  return {
    schemaVersion: '1.0',
    id: 'oracle',
    name: c.id,
    nodes,
    edges,
    workload: { rps: c.rps, readShare: c.readShare, payloadKB: 2 },
    constraints: {
      monthlyBudgetUsd: c.budgetUsd,
      maxLatencyMs: c.latencyMs,
      feasibilityMode: 'no_critical',
    },
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: loaded.ok ? loaded.bundles.pricing.snapshotId : '',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    layout: Object.fromEntries(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }])),
  };
}

export const sizingOf = (c: SearchCase): { nodeId: string; choices: SizingValues[] }[] => [
  ...(c.functionMs === undefined
    ? c.pools.map((pool) => ({
        nodeId: pool.id,
        choices: pool.tiers.flatMap((tier) => pool.counts.map((replicas) => ({ tier, replicas }))),
      }))
    : []),
  ...(c.store && c.store.tiers.length > 1
    ? [{ nodeId: 'db', choices: c.store.tiers.map((tier) => ({ tier })) }]
    : []),
];

export function withSizes(
  doc: ArchitectureDoc,
  sizes: readonly ({ nodeId: string } & SizingValues)[],
): ArchitectureDoc {
  const byId = new Map(sizes.map((s) => [s.nodeId, s]));
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const size = byId.get(node.id);
      if (!size) return node;
      return {
        ...node,
        ...(size.tier === undefined ? {} : { tier: size.tier }),
        config:
          size.replicas === undefined ? node.config : { ...node.config, replicas: size.replicas },
      };
    }),
  };
}

/** The declared space of a case, in the shape the optimizer is given. */
export function spaceOf(c: SearchCase, maxEvaluations = 100_000): DeclaredSpace {
  const doc = design(c, []);
  const bundles = bundlesFor(c);
  return {
    baseInputHash: inputHashOf(canonicalise(doc, undefined, bundles), bundles),
    switches: c.switches.map((s) =>
      s === 'alb'
        ? { switchId: 'alb', move: { moveId: 'apigw_to_alb', targetIds: ['gw'], params: {} } }
        : { switchId: 'cache', move: { moveId: 'add_cache', targetIds: ['db'], params: {} } },
    ),
    sizing: sizingOf(c),
    locks: [],
    omitted: [],
    limits: { maxTopologies: 256, maxEvaluations },
  };
}
