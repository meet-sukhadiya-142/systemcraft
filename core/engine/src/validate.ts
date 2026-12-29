import { parseConfigSchema, resolveEdgeRule, validateConfig } from '@systemcraft/catalog';
import { aliasNode } from '@systemcraft/domain';
import type {
  ArchitectureDoc,
  Bundles,
  EdgeSpec,
  Issue,
  NodeSpec,
  TrafficClass,
  VariantDef,
} from '@systemcraft/domain';
import { expectedAttempts } from './numeric.js';
import {
  CLASSES,
  type ClassMap,
  type Model,
  nameOf,
  type REdge,
  type RNode,
  type Routing,
} from './model.js';

const nameIn = (nodes: ReadonlyMap<string, RNode>, id: string): string => {
  const node = nodes.get(id);
  return node ? nameOf(node) : id;
};

// Stage 1 of the pipeline (module 03 ENG-04, A§8.3): resolve every node against the catalog and run the
// validation rules V1–V11. Errors make the result invalid; warnings and info travel with a valid result.

export const ENGINE_ARCHETYPES = new Set([
  'source',
  'source.schedule',
  'source.batch',
  'cache.edge',
  'filter',
  'limiter',
  'router.quota',
  'router.elastic',
  'router.dns',
  'router.fanout',
  'router.connections',
  'pool.instances',
  'pool.concurrency',
  'pool.partitioned',
  'batch.window',
  'cache.distributed',
  'store.primaryReplica',
  'store.requestUnits',
  'store.requestQuota',
  'buffer.queue',
  'buffer.stream',
  'sink.external',
  'sink.quota',
]);

export const ENGINE_METER_FORMULAS = new Set([
  'cost.requestsTiered',
  'cost.tierInstance',
  'cost.ipv4Hours',
  'cost.storage',
  'cost.replicas',
  'cost.replicaStorage',
  'cost.cacheNodes',
  'cost.egress',
  'cost.requests',
  'cost.publishes',
  'cost.messages',
  'cost.connectionMinutes',
  'cost.fixedMonth',
  'cost.invocations',
  'cost.workflowSteps',
  'cost.mau',
  'cost.dnsQueries',
  'cost.nlcuHours',
  'cost.apigwCache',
  'cost.cdnEgress',
  'cost.lambdaRequests',
  'cost.lambdaDuration',
  'cost.lambdaProvisioned',
  'cost.sqsRequests',
  'cost.kinesisPut',
  'cost.firehoseIngest',
  'cost.brokerStorage',
  'cost.dynamoReads',
  'cost.dynamoWrites',
  'cost.s3Puts',
  'cost.s3Gets',
  'cost.serverlessData',
  'cost.ecpu',
  'cost.resourceHours',
  'cost.botControlRequests',
  'cost.cacheDurability',
  'cost.configGBMonth',
  'cost.countMonth',
  'cost.efoData',
  'cost.efoHours',
  'cost.flagMonth',
  'cost.flinkStorage',
  'cost.ioRequests',
  'cost.kinesisEgress',
  'cost.kinesisIngress',
  'cost.kinesisShards',
  'cost.kinesisStreamHours',
  'cost.kpuHours',
  'cost.mskDataIn',
  'cost.shieldEgress',
  'cost.snsDeliveries',
]);

const HORIZON_SEC = 2628000;

export interface Validated {
  issues: Issue[];
  model?: Model;
}

const err = (code: string, message: string, extra: Partial<Issue> = {}): Issue => ({
  code,
  severity: 'error',
  message,
  ...extra,
});

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Why the engine cannot model a variant, or undefined when it can (V1). */
export function unmodelledReason(variant: VariantDef, bundles: Bundles): string | undefined {
  if (!ENGINE_ARCHETYPES.has(variant.archetype)) {
    return `Archetype ${variant.archetype} is not modelled by this engine version`;
  }
  if (variant.pendingBenchmarks?.length) {
    return `AWS publishes no ${variant.pendingBenchmarks.join(' or ')} figure; a labelled benchmark is needed first (D-47)`;
  }
  const meter = variant.meters.find((m) => !ENGINE_METER_FORMULAS.has(m.quantityFormulaId));
  if (meter) return `Meter ${meter.meterId} (${meter.quantityFormulaId}) is not modelled yet`;
  if (
    !variant.archetype.startsWith('source') &&
    !bundles.catalog.capacity.some((c) => c.variant === variant.id)
  ) {
    return 'No capacity data is recorded for this variant yet';
  }
  return undefined;
}

function resolveNode(
  original: NodeSpec,
  index: number,
  bundles: Bundles,
  issues: Issue[],
): RNode | undefined {
  // D-47: a node saved with a retired variant is read as its replacement.
  const spec = aliasNode(original, bundles.catalog.variantAliases);
  if (spec !== original) {
    issues.push({
      code: 'I_VARIANT_RENAMED',
      severity: 'info',
      message: `${original.variant} is now ${spec.variant}; the node is evaluated as ${spec.variant}`,
      ruleId: 'V1',
      nodeId: original.id,
      field: '/variant',
    });
  }
  const variant = bundles.catalog.variants.find((v) => v.id === spec.variant);
  const nodeId = spec.id;
  if (!variant) {
    issues.push(
      err('E_UNKNOWN_TYPE', `Unknown variant "${spec.variant}"`, {
        ruleId: 'V1',
        nodeId,
        field: '/variant',
      }),
    );
    return undefined;
  }
  if (variant.family !== spec.type) {
    issues.push(
      err(
        'E_UNKNOWN_TYPE',
        `Variant ${variant.id} belongs to family "${variant.family}", not "${spec.type}"`,
        {
          ruleId: 'V1',
          nodeId,
          field: '/type',
        },
      ),
    );
    return undefined;
  }
  const unmodelled = unmodelledReason(variant, bundles);
  if (unmodelled) {
    issues.push(
      err('E_UNKNOWN_TYPE', `${variant.label} is not modelled by the engine yet: ${unmodelled}`, {
        ruleId: 'V1',
        nodeId,
        hint: 'Swap it for a supported component; it is never priced at $0.',
      }),
    );
    return undefined;
  }
  const tiers = bundles.catalog.tiers.filter((t) => t.variant === variant.id);
  const tierId = spec.tier ?? variant.defaultTier;
  const tier = tierId === undefined ? undefined : tiers.find((t) => t.id === tierId);
  if (tierId !== undefined && !tier) {
    issues.push(
      err('E_CONFIG_RANGE', `Tier "${tierId}" does not exist for ${variant.label}`, {
        ruleId: 'V1',
        nodeId,
        field: '/tier',
        hint: tiers.length
          ? `Choose one of: ${tiers.map((t) => t.id).join(', ')}`
          : 'This variant has no tiers',
      }),
    );
    return undefined;
  }
  if (tiers.length > 0 && !tier) {
    issues.push(
      err('E_CONFIG_RANGE', `${variant.label} needs a tier`, {
        ruleId: 'V1',
        nodeId,
        field: '/tier',
      }),
    );
    return undefined;
  }
  const schema = parseConfigSchema(variant.configSchema);
  if (typeof schema === 'string') {
    issues.push(
      err('E_UNKNOWN_TYPE', `Variant ${variant.id} has an unusable config schema`, {
        ruleId: 'V1',
        nodeId,
      }),
    );
    return undefined;
  }
  const config: Record<string, unknown> = { ...variant.defaults, ...spec.config };
  const configIssues = validateConfig(schema, config);
  for (const issue of configIssues) {
    issues.push(
      err('E_CONFIG_RANGE', issue.message, {
        ruleId: 'V1',
        nodeId,
        field: `/config/${issue.field}`,
      }),
    );
  }
  if (configIssues.length) return undefined;

  const deploymentId = typeof config['deployment'] === 'string' ? config['deployment'] : undefined;
  const deployment = variant.deployments?.find((d) => d.deployment === deploymentId);
  const latencyEntry =
    bundles.catalog.latency.find((l) => l.variant === variant.id && l.tier === tier?.id) ??
    bundles.catalog.latency.find((l) => l.variant === variant.id && l.tier === undefined);
  const latency = latencyEntry ?? variant.latency;
  const capacity = bundles.catalog.capacity.filter(
    (c) => c.variant === variant.id && (c.tier === undefined || c.tier === tier?.id),
  );
  return {
    id: spec.id,
    spec,
    index,
    variant,
    archetype: variant.archetype,
    role: variant.role,
    tier,
    config,
    deployment,
    latency: { lfMs: latency.lfMs, lfWriteExtraMs: latency.lfWriteExtraMs, model: latency.model },
    capacity,
    syncCalls: spec.policies?.syncCalls ?? 'parallel',
  };
}

/** What leaves a store is a change feed or notification, whatever the connection says: writes only (A§8.4). */
const CHANGES: Record<TrafficClass, boolean> = { read: false, write: true };

const writePolicy = (node: RNode): string => String(node.config['writePolicy'] ?? 'invalidate');
const forwardsWrites = (cache: RNode): boolean => writePolicy(cache) !== 'invalidate';

function autoCarries(
  source: RNode,
  target: RNode,
  backedBy: ReadonlyMap<string, string>,
  callsCache: (nodeId: string, storeId: string) => boolean,
): Record<TrafficClass, boolean> {
  if (target.role === 'cache') return { read: true, write: forwardsWrites(target) };
  if (source.role === 'cache') return { read: true, write: forwardsWrites(source) };
  if (target.role === 'buffer' || target.role === 'fanout' || target.role === 'batch')
    return { read: false, write: true };
  if (
    target.role === 'store' &&
    [...backedBy.values()].includes(target.id) &&
    callsCache(source.id, target.id)
  ) {
    return { read: false, write: true };
  }
  return { read: true, write: true };
}

function explicitCarries(edge: EdgeSpec): Record<TrafficClass, boolean> | undefined {
  if (edge.carries === 'reads') return { read: true, write: false };
  if (edge.carries === 'writes') return { read: false, write: true };
  if (edge.carries === 'both') return { read: true, write: true };
  return undefined;
}

function classMapOf(edge: EdgeSpec | undefined): ClassMap {
  const map = edge?.classMap;
  return {
    read: map?.read ?? { read: 1 },
    write: map?.write ?? { write: 1 },
  };
}

function defaultRouting(source: RNode, cls: TrafficClass): Routing {
  const a = source.archetype;
  // Fan-out sends a copy down every connection: topics, stream consumer groups, schedule and batch
  // targets, and the side effects of a compute write (A§8.4).
  if (a === 'router.fanout' || a === 'buffer.stream' || a === 'batch.window') return 'fanout';
  if (a.startsWith('source.')) return 'fanout';
  if (a.startsWith('pool.') && cls === 'write') return 'fanout';
  if ((source.role === 'cache' || source.role === 'store') && cls === 'write') return 'fanout';
  return 'split';
}

/**
 * The nodes write traffic can reach: clients with a share seed writes when the read share is below 1,
 * schedules and batch sources always do, and each connection maps the classes it carries (`classMap`).
 */
function writeReach(
  nodes: ReadonlyMap<string, RNode>,
  edges: readonly REdge[],
  readShare: number,
): Set<string> {
  const reached = new Map<string, Set<TrafficClass>>();
  const queue: [string, TrafficClass][] = [];
  const visit = (id: string, cls: TrafficClass) => {
    const seen = reached.get(id) ?? new Set<TrafficClass>();
    if (seen.has(cls)) return;
    seen.add(cls);
    reached.set(id, seen);
    queue.push([id, cls]);
  };
  for (const node of nodes.values()) {
    if (node.archetype === 'source') {
      if (!(Number(node.config['share'] ?? 0) > 0)) continue;
      if (readShare > 0) visit(node.id, 'read');
      if (readShare < 1) visit(node.id, 'write');
    } else if (node.archetype.startsWith('source.')) {
      visit(node.id, 'write');
    }
  }
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [id, cls] = next;
    for (const edge of edges) {
      if (edge.source !== id || !edge.carries[cls]) continue;
      for (const [to, k] of Object.entries(edge.classMap[cls]) as [TrafficClass, number][]) {
        if (k > 0) visit(edge.target, to);
      }
    }
  }
  return new Set([...reached].filter(([, classes]) => classes.has('write')).map(([id]) => id));
}

/** V8: workload, constraints and settings ranges. */
function validateWorkload(doc: ArchitectureDoc, issues: Issue[]): void {
  const w = doc.workload;
  const bad = (field: string, message: string) =>
    issues.push(err('E_WORKLOAD_RANGE', message, { ruleId: 'V8', field }));
  if (!(w.rps >= 0)) bad('/workload/rps', 'Requests per second must be ≥ 0');
  if (!(w.readShare >= 0 && w.readShare <= 1))
    bad('/workload/readShare', 'Read share must be between 0 and 1');
  if (!(w.payloadKB > 0)) bad('/workload/payloadKB', 'Payload must be greater than 0 KB');
  if (w.asyncTargetSec !== undefined && !(w.asyncTargetSec > 0)) {
    bad('/workload/asyncTargetSec', 'The async target must be greater than 0 seconds');
  }
  if (w.peak) {
    const { multiplier, durationSec, perMonth } = w.peak;
    if (!(multiplier >= 1)) bad('/workload/peak/multiplier', 'Peak multiplier must be ≥ 1');
    if (!(durationSec >= 0)) bad('/workload/peak/durationSec', 'Peak duration must be ≥ 0 seconds');
    if (!(perMonth >= 0) || !Number.isInteger(perMonth)) {
      bad('/workload/peak/perMonth', 'Peaks per month must be a whole number ≥ 0');
    } else if (durationSec * perMonth > HORIZON_SEC) {
      bad('/workload/peak', 'Peaks cannot last longer than the month (2,628,000 s)');
    }
  }
  if (w.batch) {
    const { records, windowSec, runsPerMonth, recordsPerFile } = w.batch;
    if (!(records >= 0)) bad('/workload/batch/records', 'Batch records must be ≥ 0');
    if (!(windowSec > 0))
      bad('/workload/batch/windowSec', 'The batch window must be greater than 0 seconds');
    if (!(runsPerMonth >= 0) || !Number.isInteger(runsPerMonth)) {
      bad('/workload/batch/runsPerMonth', 'Batch runs per month must be a whole number ≥ 0');
    } else if (windowSec * runsPerMonth > HORIZON_SEC) {
      bad('/workload/batch', 'Batch windows cannot last longer than the month (2,628,000 s)');
    }
    if (recordsPerFile !== undefined && !(recordsPerFile >= 1))
      bad('/workload/batch/recordsPerFile', 'Records per file must be ≥ 1');
  }
  if (!(doc.constraints.monthlyBudgetUsd >= 0)) {
    bad('/constraints/monthlyBudgetUsd', 'The monthly budget must be ≥ 0');
  }
  if (!(doc.constraints.maxLatencyMs >= 0))
    bad('/constraints/maxLatencyMs', 'The latency target must be ≥ 0 ms');
}

/** The engine's cache backing (V7): explicit cache → store edges, else the R-CA implied edge. */
function cacheBacking(
  caches: RNode[],
  nodes: Map<string, RNode>,
  specs: readonly EdgeSpec[],
  issues: Issue[],
): Map<string, string> {
  const backedBy = new Map<string, string>();
  for (const cache of caches) {
    const explicit = specs.filter(
      (e) =>
        e.source === cache.id && nodes.get(e.target)?.role === 'store' && e.carries !== 'writes',
    );
    const [first] = explicit;
    if (first) {
      backedBy.set(cache.id, first.target);
      continue;
    }
    const callers = specs.filter((e) => e.target === cache.id).map((e) => e.source);
    const stores = new Set(
      specs
        .filter((e) => callers.includes(e.source) && nodes.get(e.target)?.role === 'store')
        .map((e) => e.target),
    );
    const [only] = [...stores];
    if (stores.size === 1 && only !== undefined) {
      backedBy.set(cache.id, only);
      issues.push({
        code: 'I_CACHE_ASIDE',
        severity: 'info',
        message: `${nameOf(cache)} misses are read from ${nameIn(nodes, only)} (cache-aside)`,
        ruleId: 'V7',
        nodeId: cache.id,
      });
    } else {
      issues.push(
        err('E_CACHE_NO_BACKING', `${nameOf(cache)} has no backing store for its misses`, {
          ruleId: 'V7',
          nodeId: cache.id,
          hint: 'Connect the cache to a database, or have exactly one caller of the cache also call one database.',
        }),
      );
    }
  }
  return backedBy;
}

export function validateAndResolve(
  doc: ArchitectureDoc,
  bundles: Bundles,
  assumption: (key: string, fallback: number) => number,
  usedAssumptions: Map<string, unknown>,
): Validated {
  const issues: Issue[] = [];

  // V1 resolve.
  const nodes = new Map<string, RNode>();
  doc.nodes.forEach((spec, index) => {
    const node = resolveNode(spec, index, bundles, issues);
    if (node) nodes.set(node.id, node);
  });
  const known = new Set(doc.nodes.map((n) => n.id));

  // V10 autoscaling: instance pools only, 1 ≤ min ≤ max, target in (0, 1] (A§8.7).
  for (const spec of doc.nodes) {
    const a = spec.policies?.autoscaling;
    if (!a) continue;
    const bad = (message: string) =>
      issues.push(
        err('E_CONFIG_RANGE', message, {
          ruleId: 'V10',
          nodeId: spec.id,
          field: '/policies/autoscaling',
        }),
      );
    const node = nodes.get(spec.id);
    if (node && node.archetype !== 'pool.instances') {
      bad(`${node.variant.label} scales on its own; autoscaling applies to instance pools only`);
    } else if (!(
      Number.isInteger(a.min) &&
      Number.isInteger(a.max) &&
      a.min >= 1 &&
      a.min <= a.max
    )) {
      bad('Autoscaling needs whole numbers with 1 ≤ min ≤ max');
    } else if (!(a.target > 0 && a.target <= 1)) {
      bad('The autoscaling target utilisation must be above 0 and at most 1');
    }
  }

  // V2 entry.
  const variantArchetype = (id: string) =>
    bundles.catalog.variants.find((v) => v.id === id)?.archetype;
  if (!doc.nodes.some((n) => variantArchetype(n.variant)?.startsWith('source'))) {
    issues.push(
      err('E_NO_ENTRY', 'The design has no client entry point', {
        ruleId: 'V2',
        hint: 'Add a client (web, mobile or partner) and connect it to your ingress.',
      }),
    );
  }

  // V3 edges: dangling, self loops, duplicates and the edge-rule pair check.
  const seen = new Set<string>();
  const goodEdges: EdgeSpec[] = [];
  for (const edge of doc.edges) {
    const edgeId = edge.id;
    if (!known.has(edge.source) || !known.has(edge.target)) {
      const missing = known.has(edge.source) ? edge.target : edge.source;
      issues.push(
        err('E_DANGLING_EDGE', `Connection ${edgeId} points at a missing component "${missing}"`, {
          ruleId: 'V3',
          edgeId,
        }),
      );
      continue;
    }
    if (edge.source === edge.target) {
      issues.push(
        err('E_SELF_LOOP', 'A component cannot call itself', {
          ruleId: 'V3',
          edgeId,
          nodeId: edge.source,
        }),
      );
      continue;
    }
    const key = `${edge.source}\u0000${edge.target}\u0000${edge.mode}`;
    if (seen.has(key)) {
      issues.push(
        err(
          'E_DUP_EDGE',
          `Duplicate ${edge.mode} connection from ${edge.source} to ${edge.target}`,
          { ruleId: 'V3', edgeId },
        ),
      );
      continue;
    }
    seen.add(key);
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (source && target) {
      const verdict = resolveEdgeRule(
        bundles.catalog.edgeRules,
        { id: source.variant.id, role: source.role },
        { id: target.variant.id, role: target.role },
        edge.mode,
      );
      if (!verdict.ok) {
        issues.push(
          err(
            'E_EDGE_PAIR',
            `${capitalise(article(source.role))} ${source.role} cannot make ${article(edge.mode)} ${edge.mode} call to ${article(target.role)} ${target.role}`,
            {
              ruleId: 'V3',
              edgeId,
              field: '/mode',
              hint: verdict.allowedModes.length
                ? `Use a ${verdict.allowedModes.join(' or ')} connection instead.`
                : `No connection from ${source.role} to ${target.role} is allowed; ${verdict.rule?.note ?? 'route it through an ingress or compute layer.'}`,
            },
          ),
        );
      }
    }
    goodEdges.push(edge);
  }

  validateWorkload(doc, issues);

  // V9 / edge ranges.
  for (const edge of goodEdges) {
    const edgeId = edge.id;
    const range = (field: string, message: string) =>
      issues.push(err('E_CONFIG_RANGE', message, { ruleId: 'V9', edgeId, field }));
    const routingErr = (field: string, message: string) =>
      issues.push(err('E_ROUTING', message, { ruleId: 'V9', edgeId, field }));
    if (edge.weight !== undefined && !(edge.weight >= 0))
      routingErr('/weight', 'Weights must be ≥ 0');
    for (const cls of CLASSES) {
      const share = edge.share?.[cls];
      if (share !== undefined && !(share >= 0 && share <= 1))
        routingErr(`/share/${cls}`, 'Shares must be between 0 and 1');
    }
    if (edge.retry) {
      if (!(edge.retry.failureRate >= 0 && edge.retry.failureRate <= 1)) {
        routingErr('/retry/failureRate', 'Failure rate must be between 0 and 1');
      }
      if (
        !(edge.retry.maxRetries >= 0) ||
        !Number.isInteger(edge.retry.maxRetries) ||
        edge.retry.maxRetries > 10
      ) {
        range('/retry/maxRetries', 'Retries must be a whole number from 0 to 10');
      }
    }
    if (edge.callsPerRequest !== undefined && !(edge.callsPerRequest >= 0))
      range('/callsPerRequest', 'Calls per request must be ≥ 0');
    if (edge.hopLatencyMs !== undefined && !(edge.hopLatencyMs >= 0))
      range('/hopLatencyMs', 'Hop latency must be ≥ 0 ms');
    if (edge.payloadKB !== undefined && !(edge.payloadKB > 0))
      range('/payloadKB', 'Payload must be greater than 0 KB');
    if (edge.itemsPerFile !== undefined && !(edge.itemsPerFile >= 1))
      range('/itemsPerFile', 'Items per file must be 1 or more');
    for (const [from, to] of Object.entries(edge.classMap ?? {})) {
      for (const [cls, factor] of Object.entries(to ?? {})) {
        if (!(isFiniteNumber(factor) && factor >= 0))
          range(`/classMap/${from}/${cls}`, 'Class conversion factors must be ≥ 0');
      }
    }
  }

  // Client shares.
  const clients = [...nodes.values()].filter((n) => n.archetype === 'source');
  if (clients.length > 0 && clients.every((c) => Number(c.config['share']) === 0)) {
    issues.push(
      err('E_ROUTING', 'At least one client needs a traffic share above 0', {
        ruleId: 'V9',
        nodeId: clients[0]?.id,
        field: '/config/share',
      }),
    );
  }

  // V4 Kahn order (ID tie-break) over the resolvable edges.
  const sortedIds = [...known].sort();
  const indegree = new Map(sortedIds.map((id) => [id, 0]));
  for (const e of goodEdges) indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
  const ready = sortedIds.filter((id) => indegree.get(id) === 0);
  const order: string[] = [];
  while (ready.length) {
    ready.sort();
    const id = ready.shift() as string;
    order.push(id);
    for (const e of goodEdges.filter((x) => x.source === id)) {
      const left = (indegree.get(e.target) ?? 0) - 1;
      indegree.set(e.target, left);
      if (left === 0) ready.push(e.target);
    }
  }
  if (order.length < sortedIds.length) {
    const stuck = sortedIds.filter((id) => !order.includes(id));
    issues.push(
      err('E_CYCLE', `The design has a call cycle through ${stuck.join(', ')}`, {
        ruleId: 'V4',
        nodeId: stuck[0],
        hint: 'Calls must flow one way; break the loop or make the return path asynchronous through a queue.',
      }),
    );
  }

  // V5 reachability.
  const reached = new Set<string>();
  const stack = sortedIds.filter((id) => nodes.get(id)?.archetype.startsWith('source'));
  while (stack.length) {
    const id = stack.pop() as string;
    if (reached.has(id)) continue;
    reached.add(id);
    for (const e of goodEdges) if (e.source === id) stack.push(e.target);
  }
  for (const id of sortedIds) {
    if (!reached.has(id) && nodes.has(id) && !nodes.get(id)?.archetype.startsWith('source')) {
      issues.push({
        code: 'W_UNREACHABLE',
        severity: 'warning',
        message: `${nameIn(nodes, id)} receives no traffic from any client`,
        ruleId: 'V5',
        nodeId: id,
      });
    }
  }

  // V7 caches.
  const caches = sortedIds
    .map((id) => nodes.get(id))
    .filter((n): n is RNode => n?.role === 'cache');
  const backedBy = cacheBacking(caches, nodes, goodEdges, issues);
  const callsCache = (nodeId: string, storeId: string) =>
    goodEdges.some((e) => e.source === nodeId && backedBy.get(e.target) === storeId);

  // Resolve edges (carries, routing, attempts …).
  const edges: REdge[] = [];
  for (const spec of goodEdges) {
    const source = nodes.get(spec.source);
    const target = nodes.get(spec.target);
    if (!source || !target) continue;
    const carries =
      source.role === 'store'
        ? CHANGES
        : (explicitCarries(spec) ?? autoCarries(source, target, backedBy, callsCache));
    const routing = {} as Record<TrafficClass, Routing>;
    const share = {} as Record<TrafficClass, number>;
    for (const cls of CLASSES) {
      const explicitShare = spec.share?.[cls];
      routing[cls] =
        spec.routing?.[cls] ??
        (explicitShare !== undefined ? 'fanout' : defaultRouting(source, cls));
      share[cls] = explicitShare ?? 1;
    }
    const hopMs = spec.hopLatencyMs ?? assumption('edge.hopLatencyMs', 0);
    edges.push({
      id: spec.id,
      spec,
      index: doc.edges.indexOf(spec),
      source: spec.source,
      target: spec.target,
      mode: spec.mode,
      carries,
      routing,
      weight: spec.weight ?? 1,
      share,
      calls: spec.callsPerRequest ?? 1,
      attempts:
        spec.mode === 'sync' && spec.retry
          ? expectedAttempts(spec.retry.failureRate, spec.retry.maxRetries)
          : 1,
      classMap: classMapOf(spec),
      hopMs,
      payloadKB: spec.payloadKB ?? doc.workload.payloadKB,
      itemsPerFile: target.archetype === 'store.requestQuota' ? (spec.itemsPerFile ?? 1) : 1,
      implied: false,
    });
  }
  for (const [cacheId, storeId] of backedBy) {
    if (edges.some((e) => e.source === cacheId && e.target === storeId)) continue;
    edges.push({
      id: `${cacheId}~${storeId}`,
      spec: undefined,
      index: -1,
      source: cacheId,
      target: storeId,
      mode: 'sync',
      carries: { read: true, write: false },
      routing: { read: 'split', write: 'fanout' },
      weight: 1,
      share: { read: 1, write: 1 },
      calls: 1,
      attempts: 1,
      classMap: classMapOf(undefined),
      hopMs: assumption('edge.hopLatencyMs', 0),
      payloadKB: doc.workload.payloadKB,
      itemsPerFile: 1,
      implied: true,
    });
  }

  // V7 write paths. "Receives writes" means write traffic can reach the node from a seed, following
  // each connection's class map, so a read-only lookup cache whose store gets no writes needs no
  // invalidation path (A§8.3 errata 2026-12-18, module 03 V7).
  const writers = writeReach(nodes, edges, doc.workload.readShare);
  for (const cache of caches) {
    const storeId = backedBy.get(cache.id);
    if (storeId === undefined) continue;
    const policy = writePolicy(cache);
    const cacheGetsWrites = writers.has(cache.id);
    if (policy === 'invalidate') {
      const callers = edges.filter((e) => e.target === cache.id).map((e) => e.source);
      for (const caller of new Set(callers)) {
        const receivesWrites = writers.has(caller);
        const writesStore = edges.some(
          (e) => e.source === caller && e.target === storeId && e.carries.write,
        );
        const writesElsewhere = edges.some(
          (e) => e.source === caller && e.target !== cache.id && e.carries.write,
        );
        if (receivesWrites && !writesStore && !writesElsewhere) {
          issues.push(
            err(
              'E_NO_WRITE_PATH',
              `${nameIn(nodes, caller)} receives writes but has no write path to ${nameIn(nodes, storeId)}`,
              {
                ruleId: 'V7',
                nodeId: caller,
                hint: `Connect ${caller} to ${storeId} with a connection that carries writes.`,
              },
            ),
          );
        }
      }
      if (cacheGetsWrites) {
        issues.push(
          err(
            'E_NO_WRITE_PATH',
            `${nameOf(cache)} receives writes but its invalidate policy never forwards them`,
            {
              ruleId: 'V7',
              nodeId: cache.id,
              hint: 'Send writes to the database directly, or use a write-through or write-behind policy.',
            },
          ),
        );
      }
    } else {
      const wantMode = policy === 'write-through' ? 'sync' : 'async';
      const route = edges.find(
        (e) => e.source === cache.id && e.target === storeId && e.mode === wantMode && !e.implied,
      );
      if (!route) {
        issues.push(
          err(
            'E_CACHE_WRITE_ROUTE',
            `${policy} needs a ${wantMode} connection from ${nameOf(cache)} to its store`,
            {
              ruleId: 'V7',
              nodeId: cache.id,
              hint: `Add a ${wantMode} connection ${cache.id} → ${storeId} that carries writes.`,
            },
          ),
        );
      } else {
        route.carries = { read: route.carries.read, write: true };
      }
    }
  }

  // V6 a processing queue or stream needs a consumer.
  for (const id of sortedIds) {
    const node = nodes.get(id);
    if (!node?.archetype.startsWith('buffer.') || node.config['role'] === 'deadLetter') continue;
    if (edges.some((e) => e.source === id)) continue;
    issues.push({
      code: 'W_NO_CONSUMER',
      severity: 'warning',
      message: `${nameOf(node)} has no consumer: messages pile up and are never processed`,
      ruleId: 'V6',
      nodeId: id,
      hint: 'Connect a worker or function to drain it, or mark it as a dead-letter queue.',
    });
  }

  // V9 split weights per (source, class).
  for (const id of sortedIds) {
    for (const cls of CLASSES) {
      const split = edges.filter(
        (e) => e.source === id && e.carries[cls] && e.routing[cls] === 'split' && !e.implied,
      );
      if (split.length === 0) continue;
      const sum = split.reduce((total, e) => total + e.weight, 0);
      if (!(sum > 0)) {
        issues.push(
          err('E_ROUTING', `The ${cls} weights out of ${id} must add up to more than 0`, {
            ruleId: 'V9',
            nodeId: id,
          }),
        );
      } else if (split.some((e) => e.spec?.weight !== undefined) && sum !== 1 && split.length > 1) {
        issues.push({
          code: 'I_WEIGHTS_NORMALISED',
          severity: 'info',
          message: `The ${cls} weights out of ${id} add up to ${sum}; they are normalised to 1`,
          ruleId: 'V9',
          nodeId: id,
        });
      }
    }
    // A router must be able to route every class it receives.
    const node = nodes.get(id);
    if (node && (node.archetype.startsWith('router.') || node.archetype === 'pool.instances')) {
      for (const cls of CLASSES) {
        const inbound = edges.some((e) => e.target === id && e.carries[cls]);
        const outbound = edges.some((e) => e.source === id && e.carries[cls]);
        const anyOut = edges.some((e) => e.source === id);
        if (inbound && anyOut && !outbound && node.archetype.startsWith('router.')) {
          issues.push(
            err(
              'E_ROUTING',
              `${nameOf(node)} receives ${cls}s but no connection out of it carries them`,
              { ruleId: 'V9', nodeId: id },
            ),
          );
        }
      }
    }
  }

  // V9 every offered class leaves each client that sends traffic.
  const offered = CLASSES.filter((cls) =>
    cls === 'read' ? doc.workload.readShare > 0 : doc.workload.readShare < 1,
  );
  for (const client of clients) {
    if (!(Number(client.config['share']) > 0)) continue;
    const out = edges.filter((e) => e.source === client.id);
    const missing = offered.filter((cls) => !out.some((e) => e.carries[cls]));
    if (missing.length === 0) continue;
    const label = nameOf(client);
    issues.push(
      err(
        'E_ROUTING',
        out.length === 0
          ? `${label} sends traffic but is not connected to anything`
          : `${label} sends ${missing.join(' and ')}s but no connection out of it carries them`,
        {
          ruleId: 'V9',
          nodeId: client.id,
          hint: 'Connect the client to its entry point, or set its traffic share to 0.',
        },
      ),
    );
  }

  // V11 payload limits.
  for (const edge of edges) {
    const limit = nodes.get(edge.target)?.variant.limits.maxPayloadKB;
    if (limit !== undefined && edge.payloadKB > limit) {
      issues.push(
        err(
          'E_LIMIT',
          `A ${edge.payloadKB} KB payload exceeds ${nodes.get(edge.target)?.variant.label ?? edge.target}'s ${limit} KB limit`,
          {
            ruleId: 'V11',
            edgeId: edge.implied ? undefined : edge.id,
            nodeId: edge.target,
          },
        ),
      );
    }
  }

  if (issues.some((i) => i.severity === 'error')) return { issues };

  // Matching assumption reads for the record (assumptionsApplied).
  const out = new Map<string, REdge[]>(sortedIds.map((id) => [id, []]));
  const inn = new Map<string, REdge[]>(sortedIds.map((id) => [id, []]));
  for (const e of edges) {
    out.get(e.source)?.push(e);
    inn.get(e.target)?.push(e);
  }
  return {
    issues,
    model: {
      nodes,
      edges,
      nodeIds: sortedIds,
      out,
      in: inn,
      order,
      assumption,
      usedAssumptions,
      groups: doc.groups ?? [],
      ...(doc.workload.batch
        ? {
            batch: {
              records: doc.workload.batch.records,
              windowSec: doc.workload.batch.windowSec,
              runsPerMonth: doc.workload.batch.runsPerMonth,
              ...(doc.workload.batch.recordsPerFile === undefined
                ? {}
                : { recordsPerFile: doc.workload.batch.recordsPerFile }),
            },
          }
        : {}),
      asyncTargetSec:
        doc.workload.asyncTargetSec ??
        ([...nodes.values()].some((n) => n.archetype.startsWith('buffer.'))
          ? assumption('workload.asyncTargetSec', 300)
          : 300),
    },
  };
}

/** "a" or "an" before a role or mode name (all of them are spelt as they sound). */
const article = (word: string) => (/^[aeiou]/.test(word) ? 'an' : 'a');
const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
