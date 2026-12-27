import type { ArchitectureDoc, Bundles, EdgeSpec, NodeSpec, VariantDef } from '@systemcraft/domain';
import { aliasNode, isAurora, sendsEmail, standInOf, toPointer } from '@systemcraft/domain';

// A structural view of a design for the predicates (A§10.4.4): every check reads catalog roles, archetypes and
// durability classes, edges and policies — never a node's name or label. Pure and cached per document.

type Policies = NonNullable<NodeSpec['policies']>;

export interface GNode {
  id: string;
  index: number;
  spec: NodeSpec;
  variant: VariantDef | undefined;
  family: string;
  role: VariantDef['role'] | null;
  archetype: VariantDef['archetype'] | null;
  durability: VariantDef['durability'] | null;
  /** Variant defaults overlaid with the node's own settings. */
  config: Readonly<Record<string, unknown>>;
  policies: Readonly<Policies>;
}

export interface GEdge {
  id: string;
  index: number;
  spec: EdgeSpec;
  source: string;
  target: string;
  sync: boolean;
  /** Write traffic arrives at the target as writes (a `w→r` class map turns it into lookups). */
  deliversWrites: boolean;
  carriesReads: boolean;
}

export interface DesignGraph {
  doc: ArchitectureDoc;
  nodes: ReadonlyMap<string, GNode>;
  edges: readonly GEdge[];
  out(nodeId: string): readonly GEdge[];
  in(nodeId: string): readonly GEdge[];
  node(nodeId: string): GNode | undefined;
  list(): readonly GNode[];
}

const cache = new WeakMap<ArchitectureDoc, WeakMap<Bundles, DesignGraph>>();

const carriesWrites = (edge: EdgeSpec) => edge.carries !== 'reads';
const carriesReads = (edge: EdgeSpec) => edge.carries !== 'writes';

function deliversWrites(edge: EdgeSpec): boolean {
  if (!carriesWrites(edge)) return false;
  const writes = edge.classMap?.write;
  return writes === undefined ? true : (writes.write ?? 0) > 0;
}

export function designGraph(doc: ArchitectureDoc, bundles: Bundles): DesignGraph {
  let byBundles = cache.get(doc);
  const hit = byBundles?.get(bundles);
  if (hit) return hit;

  const variants = new Map(bundles.catalog.variants.map((v) => [v.id, v]));
  const nodes = new Map<string, GNode>();
  doc.nodes.forEach((saved, index) => {
    // D-47: a retired variant is read as its replacement, as the engine does.
    const spec = aliasNode(saved, bundles.catalog.variantAliases);
    const variant = variants.get(spec.variant);
    const standIn = standInOf(spec);
    nodes.set(spec.id, {
      id: spec.id,
      index,
      spec,
      variant,
      family: standIn?.family ?? variant?.family ?? spec.variant.split('.')[0] ?? spec.type,
      role: standIn?.role ?? variant?.role ?? null,
      archetype: standIn?.archetype ?? variant?.archetype ?? null,
      durability: variant?.durability ?? null,
      config: {
        ...(variant?.defaults ?? {}),
        // Calls to someone else's system get a timeout unless the caller sets its own (team assumption).
        ...(standIn?.role === 'sink' ? { timeoutMs: 3000 } : {}),
        ...spec.config,
      },
      policies: spec.policies ?? {},
    });
  });
  const edges: GEdge[] = doc.edges
    .map((spec, index) => ({
      id: spec.id,
      index,
      spec,
      source: spec.source,
      target: spec.target,
      sync: spec.mode === 'sync',
      deliversWrites: deliversWrites(spec),
      carriesReads: carriesReads(spec),
    }))
    .filter((e) => nodes.has(e.source) && nodes.has(e.target));
  const out = new Map<string, GEdge[]>();
  const inc = new Map<string, GEdge[]>();
  for (const edge of edges) {
    out.set(edge.source, [...(out.get(edge.source) ?? []), edge]);
    inc.set(edge.target, [...(inc.get(edge.target) ?? []), edge]);
  }
  const list = [...nodes.values()];
  const graph: DesignGraph = {
    doc,
    nodes,
    edges,
    out: (id) => out.get(id) ?? [],
    in: (id) => inc.get(id) ?? [],
    node: (id) => nodes.get(id),
    list: () => list,
  };
  if (!byBundles) {
    byBundles = new WeakMap();
    cache.set(doc, byBundles);
  }
  byBundles.set(bundles, graph);
  return graph;
}

// ── Classification by catalog structure ─────────────────────────────────────────────────────────

export const isEntry = (n: GNode) => n.role === 'entry';
/** Clients and partners: the public entry points (not batch sources or schedules). */
export const isPublicEntry = (n: GNode) => n.archetype === 'source';
export const isScheduler = (n: GNode) => n.archetype === 'source.schedule';
export const isBatchSource = (n: GNode) => n.archetype === 'source.batch';
export const isCompute = (n: GNode) => n.role === 'compute';
export const isConsumer = (n: GNode) => n.role === 'compute' || n.role === 'batch';
export const isBuffer = (n: GNode) => n.role === 'buffer';
export const isQueue = (n: GNode) => n.archetype === 'buffer.queue';
export const isStream = (n: GNode) => n.archetype === 'buffer.stream';
export const isDeadLetter = (n: GNode) => isQueue(n) && n.config['role'] === 'deadLetter';
export const isFanout = (n: GNode) => n.role === 'fanout';
export const isStore = (n: GNode) => n.role === 'store';
export const isSystemOfRecord = (n: GNode) => n.durability === 'system_of_record';
export const isDurable = (n: GNode) =>
  n.durability === 'system_of_record' || n.durability === 'durable_buffer';
export const isDistributedCache = (n: GNode) => n.archetype === 'cache.distributed';
export const isCdn = (n: GNode) => n.archetype === 'cache.edge';
export const isRelational = (n: GNode) => n.archetype === 'store.primaryReplica';
export const isKeyValue = (n: GNode) => n.archetype === 'store.requestUnits';
export const isDatabase = (n: GNode) => isRelational(n) || isKeyValue(n);
export const isObjectStorage = (n: GNode) => n.archetype === 'store.requestQuota';
export const isThirdParty = (n: GNode) => n.family === 'external';
export const isPaymentSink = (n: GNode) =>
  n.spec.variant === 'external.payment' || standInOf(n.spec)?.as === 'external.payment';
/** An email sink: an SES node, or (D-47) an SNS topic with an email subscription. */
export const isEmailSink = (n: GNode) => n.family === 'email' || sendsEmail(n.spec);
export const isLimiter = (n: GNode) => n.archetype === 'limiter';
export const isFilter = (n: GNode) => n.archetype === 'filter';
export const isGateway = (n: GNode) => n.archetype === 'router.quota' && n.family === 'apiGateway';
export const isLoadBalancer = (n: GNode) => n.archetype === 'router.elastic';
export const isWorkflow = (n: GNode) => n.family === 'workflow';
export const isWarehouse = (n: GNode) => n.family === 'warehouse';
export const isSearch = (n: GNode) => n.family === 'search';
export const isServerlessPool = (n: GNode) => n.archetype === 'pool.concurrency';
export const isInstancePool = (n: GNode) => n.archetype === 'pool.instances';

const bool = (value: unknown) => value === true;
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** A consumed queue or stream has a dead-letter path: its own DLQ setting or an edge to a dead-letter queue. */
export function hasDeadLetter(g: DesignGraph, n: GNode): boolean {
  if (bool(n.config['dlq'])) return true;
  const toDlq = (id: string) => g.out(id).some((e) => isDeadLetter(g.node(e.target)!));
  return toDlq(n.id) || g.out(n.id).some((e) => toDlq(e.target));
}

/** Instances that serve traffic: `replicas`, or the autoscaling minimum. */
export function replicasOf(n: GNode): number | undefined {
  return num(n.policies.autoscaling?.min) ?? num(n.config['replicas']);
}

/**
 * Whether a stateful tier survives the loss of one availability zone (REL-01, TR-14). Regional managed services
 * (DynamoDB, S3, SQS, Kinesis, Firehose, Glue, Redshift Serverless) spread across zones by design.
 */
export function isMultiAz(n: GNode): boolean {
  switch (n.archetype) {
    case 'store.primaryReplica':
      if (isAurora(n.spec)) return (num(n.config['readReplicas']) ?? 0) >= 1;
      return (
        n.config['deployment'] === 'multiAzInstance' || n.config['deployment'] === 'multiAzCluster'
      );
    case 'cache.distributed':
      return (
        n.spec.variant === 'cache.redisServerless' || (num(n.config['replicasPerShard']) ?? 0) >= 1
      );
    case 'pool.instances':
      return (replicasOf(n) ?? 1) >= 2;
    case 'buffer.stream':
      return n.spec.variant !== 'stream.msk' || (num(n.config['brokers']) ?? 2) >= 2;
    default:
      return true;
  }
}

/** Stateful tiers whose zone placement the design chooses: systems of record and distributed caches. */
export const isStatefulTier = (n: GNode) =>
  (isSystemOfRecord(n) || isDistributedCache(n)) && n.role !== 'batch';

/** Stateless tiers that run on instances the design sizes (containers, VMs, container workers). */
export const isStatelessInstanceTier = (n: GNode) => isCompute(n) && isInstancePool(n);

/** Strong consistency for transactional state: relational primaries, or DynamoDB with strong reads. */
export const isStronglyConsistentStore = (n: GNode) =>
  isRelational(n) || (isKeyValue(n) && n.config['readConsistency'] === 'strong');

// ── Paths ──────────────────────────────────────────────────────────────────────────────────────

/** Every node reachable from `from` (excluded) along edges accepted by `follow`. */
export function reachable(
  g: DesignGraph,
  from: string,
  follow: (e: GEdge) => boolean = () => true,
): Set<string> {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const e of g.out(id)) {
      if (!follow(e) || seen.has(e.target)) continue;
      seen.add(e.target);
      stack.push(e.target);
    }
  }
  return seen;
}

/**
 * Simple paths from `from` along accepted edges, each ending where `stop` holds or where no accepted edge leaves.
 * Bounded by `limit` paths so a dense graph stays cheap; designs have at most 300 edges.
 */
export function paths(
  g: DesignGraph,
  from: string,
  follow: (e: GEdge) => boolean,
  stop: (n: GNode) => boolean,
  limit = 2000,
): GEdge[][] {
  const found: GEdge[][] = [];
  const walk = (id: string, trail: GEdge[], seen: Set<string>) => {
    if (found.length >= limit) return;
    const next = g.out(id).filter((e) => follow(e) && !seen.has(e.target));
    if (next.length === 0) {
      if (trail.length > 0) found.push(trail);
      return;
    }
    for (const e of next) {
      const target = g.node(e.target)!;
      const extended = [...trail, e];
      if (stop(target)) found.push(extended);
      else walk(e.target, extended, new Set([...seen, e.target]));
    }
  };
  walk(from, [], new Set([from]));
  return found;
}

// ── Evidence ───────────────────────────────────────────────────────────────────────────────────

export const nodePointer = (n: GNode, ...rest: string[]) => toPointer(['nodes', n.index, ...rest]);
export const edgePointer = (e: GEdge, ...rest: string[]) => toPointer(['edges', e.index, ...rest]);
export const unique = <T>(items: Iterable<T>): T[] => [...new Set(items)];
