import { isAurora, type PredicateOutcome, type ValidResult } from '@systemcraft/domain';
import {
  type DesignGraph,
  edgePointer,
  type GEdge,
  type GNode,
  hasDeadLetter,
  isBatchSource,
  isBuffer,
  isCdn,
  isCompute,
  isConsumer,
  isDatabase,
  isDeadLetter,
  isDistributedCache,
  isDurable,
  isEmailSink,
  isEntry,
  isFilter,
  isGateway,
  isInstancePool,
  isKeyValue,
  isLimiter,
  isMultiAz,
  isObjectStorage,
  isPaymentSink,
  isPublicEntry,
  isQueue,
  isRelational,
  isScheduler,
  isSearch,
  isServerlessPool,
  isStatefulTier,
  isStatelessInstanceTier,
  isStore,
  isStream,
  isStronglyConsistentStore,
  isSystemOfRecord,
  isThirdParty,
  isWarehouse,
  isWorkflow,
  nodePointer,
  paths,
  reachable,
  replicasOf,
} from '../graph.js';
import type { PredicateContext } from './context.js';
import { all, Evidence, fail, notApplicable, pass } from './outcome.js';

// Requirement predicates (A§10.4.4, module 10 §2.6): pure checks of paths and policies, never of names. Each returns
// `pass` with the nodes, edges and pointers that satisfy it, `fail` with the reason, or `not_applicable`.

type Check = (ctx: PredicateContext) => PredicateOutcome;

const HEALTHY_LIMIT = 0.95;
/** The setting that puts a stateful tier in more than one zone. */
const zoneSetting = (n: GNode): string =>
  isAurora(n.spec)
    ? 'readReplicas'
    : isRelational(n)
      ? 'deployment'
      : // A search cluster survives a zone by its number of nodes, which the sizer chooses.
        n.archetype === 'pool.instances'
        ? 'replicas'
        : 'replicasPerShard';

// ── Shared building blocks ─────────────────────────────────────────────────────────────────────

/** What a synchronous call into a third party lacks: retries with backoff and a circuit breaker on the caller. */
export function guardGaps(caller: GNode, sink: GNode): string[] {
  const gaps: string[] = [];
  const timeout = caller.policies.timeoutMs ?? sink.config['timeoutMs'];
  if (typeof timeout !== 'number') gaps.push('a timeout');
  const retries = caller.policies.retries;
  if (!retries || retries.max < 1 || !retries.backoff) gaps.push('retries with backoff');
  if (caller.policies.circuitBreaker !== true) gaps.push('a circuit breaker');
  return gaps;
}

const guardPointers = (caller: GNode) => [
  nodePointer(caller, 'policies', 'retries'),
  nodePointer(caller, 'policies', 'circuitBreaker'),
];

/** Whether `node` is reached from a public entry along synchronous edges with no queue or stream on the way. */
export function syncFromEntry(g: DesignGraph, nodeId: string): boolean {
  const seen = new Set<string>([nodeId]);
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const e of g.in(id)) {
      const source = g.node(e.source)!;
      if (!e.sync || isBuffer(source) || seen.has(source.id)) continue;
      if (isPublicEntry(source)) return true;
      seen.add(source.id);
      stack.push(source.id);
    }
  }
  return false;
}

/** Nodes upstream of `nodeId` (any edge), the node itself included. */
function upstream(g: DesignGraph, nodeId: string): Set<string> {
  const seen = new Set<string>([nodeId]);
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const e of g.in(id)) {
      if (seen.has(e.source)) continue;
      seen.add(e.source);
      stack.push(e.source);
    }
  }
  return seen;
}

/** The clients, schedules and batch sources whose traffic can reach `nodeId`: what starts the work there. */
const startersOf = (g: DesignGraph, nodeId: string): GNode[] =>
  [...upstream(g, nodeId)].map((id) => g.node(id)!).filter((n) => isEntry(n) && n.id !== nodeId);

/** A strongly consistent system of record written by the caller or by compute upstream of it (order state). */
function orderStore(g: DesignGraph, caller: GNode): { store: GNode; edge: GEdge } | null {
  for (const id of upstream(g, caller.id)) {
    const n = g.node(id)!;
    if (!isCompute(n)) continue;
    for (const e of g.out(id)) {
      const target = g.node(e.target)!;
      if (e.deliversWrites && isSystemOfRecord(target) && isStronglyConsistentStore(target)) {
        return { store: target, edge: e };
      }
    }
  }
  return null;
}

/** The caller consumes a durable buffer asynchronously and is idempotent. */
function bufferedIdempotent(g: DesignGraph, caller: GNode): GEdge | null {
  if (!isCompute(caller) || caller.policies.idempotent !== true) return null;
  return (
    g
      .in(caller.id)
      .find((e) => !e.sync && isBuffer(g.node(e.source)!) && isDurable(g.node(e.source)!)) ?? null
  );
}

/** Paths from every public entry to the first compute node they reach along synchronous edges. */
export function entryToCompute(g: DesignGraph): GEdge[][] {
  return g
    .list()
    .filter(isPublicEntry)
    .flatMap((entry) => paths(g, entry.id, (e) => e.sync, isCompute))
    .filter((trail) => isCompute(g.node(trail[trail.length - 1]!.target)!));
}

/** Entries (clients, partners, batch sources) and every node their writes reach. */
const writeEntries = (g: DesignGraph) =>
  g.list().filter((n) => isPublicEntry(n) || isBatchSource(n));

/** A third-party, email or identity sink: an external effect of a write, not where our data is kept. */
const isSink = (n: GNode) => n.role === 'sink';

/**
 * TR-09 part 1: every write path from an entry passes a system of record or a durable buffer. A write handed to an
 * external sink is its effect, not our record, so a node that also records the write durably is covered; a node whose
 * writes end only at sinks is not. Returns the entry write edges that fail, and every node entry writes reach.
 */
export function durableWritePaths(g: DesignGraph): {
  gaps: { entry: GNode; edge: GEdge }[];
  reached: Set<string>;
} {
  const durable = new Map<string, boolean>();
  const reachesDurable = (nodeId: string, trail: Set<string>): boolean => {
    const known = durable.get(nodeId);
    if (known !== undefined) return known;
    const n = g.node(nodeId)!;
    if (isDurable(n)) return true;
    const writes = g
      .out(nodeId)
      .filter((e) => e.deliversWrites && !trail.has(e.target) && !isSink(g.node(e.target)!));
    const ok =
      writes.length > 0 &&
      writes.every((e) => reachesDurable(e.target, new Set([...trail, e.target])));
    durable.set(nodeId, ok);
    return ok;
  };
  const gaps: { entry: GNode; edge: GEdge }[] = [];
  const reached = new Set<string>();
  for (const entry of writeEntries(g)) {
    for (const e of g
      .out(entry.id)
      .filter((edge) => edge.deliversWrites && !isSink(g.node(edge.target)!))) {
      if (!reachesDurable(e.target, new Set([entry.id, e.target]))) gaps.push({ entry, edge: e });
    }
    for (const n of reachable(g, entry.id, (edge) => edge.deliversWrites)) reached.add(n);
  }
  return { gaps, reached };
}

/** DATA-02: entries that send writes but whose writes reach no system of record or durable buffer at all. */
export function entriesWithoutDurableWrites(g: DesignGraph): GNode[] {
  return writeEntries(g).filter((entry) => {
    if (!g.out(entry.id).some((e) => e.deliversWrites)) return false;
    const reached = reachable(g, entry.id, (e) => e.deliversWrites);
    return ![...reached].some((id) => isDurable(g.node(id)!));
  });
}

const worstOverRegimes = (
  result: ValidResult,
  read: (regime: ValidResult['regimes'][string]) => number | 'unbounded' | undefined,
): number | 'unbounded' | undefined => {
  let worst: number | undefined;
  for (const regime of Object.values(result.regimes)) {
    const value = read(regime);
    if (value === undefined) continue;
    if (value === 'unbounded') return 'unbounded';
    if (worst === undefined || value > worst) worst = value;
  }
  return worst;
};

// ── Capabilities ───────────────────────────────────────────────────────────────────────────────

/** payments.checkout (TR-04, TR-05, TR-18). */
export const paymentCheckout: Check = ({ g, policy }) => {
  const id = 'payment_checkout';
  const sinks = g.list().filter(isPaymentSink);
  if (sinks.length === 0) return fail(id, new Evidence(), 'no payment provider in the design');
  const syncRequired = policy.traits.includes('requires_sync_confirmation');
  const evidence = new Evidence();
  const problems: string[] = [];
  // Checkout is the customer's own request. A charge only a schedule starts is billing, whatever queue sits before it.
  if (!sinks.some((sink) => startersOf(g, sink.id).some(isPublicEntry))) {
    const others = new Set(sinks.flatMap((sink) => startersOf(g, sink.id).map((n) => n.id)));
    problems.push(
      `no customer request leads to ${sinks.map((s) => s.id).join(', ')}${others.size > 0 ? `, only ${[...others].sort().join(', ')}` : ''}`,
    );
  }
  for (const sink of sinks) {
    evidence.node(sink);
    const calls = g.in(sink.id);
    if (calls.length === 0) problems.push(`nothing calls ${sink.id}`);
    for (const call of calls) {
      const caller = g.node(call.source)!;
      evidence
        .edge(call)
        .node(caller)
        .pointer(...guardPointers(caller));
      const gaps = guardGaps(caller, sink);
      if (gaps.length > 0) problems.push(`${call.id} lacks ${gaps.join(', ')}`);
      const order = orderStore(g, caller);
      if (order) evidence.node(order.store).edge(order.edge);
      else
        problems.push(
          `no strongly consistent system of record holds the order state for ${call.id}`,
        );
      if (syncRequired) {
        if (!call.sync) problems.push(`${call.id} is asynchronous but confirmation is synchronous`);
        else if (!syncFromEntry(g, caller.id)) {
          problems.push(`a queue or asynchronous hop sits on the payment path before ${call.id}`);
        }
      } else {
        const buffered = bufferedIdempotent(g, caller);
        if (buffered)
          evidence.edge(buffered).pointer(nodePointer(caller, 'policies', 'idempotent'));
        else
          problems.push(`${call.id} is not made by an idempotent worker behind a durable buffer`);
      }
    }
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** notifications.email (TR-07): async into a queue or topic with a DLQ, then a consumer, then the email sink. */
export const asyncNotifications: Check = ({ g }) => {
  const id = 'async_notifications';
  const sinks = g.list().filter(isEmailSink);
  if (sinks.length === 0) return fail(id, new Evidence(), 'no email sink in the design');
  const evidence = new Evidence();
  const problems: string[] = [];
  for (const sink of sinks) {
    evidence.node(sink);
    let ok = false;
    for (const call of g.in(sink.id)) {
      const consumer = g.node(call.source)!;
      if (!isCompute(consumer)) continue;
      for (const feed of g.in(consumer.id)) {
        const buffer = g.node(feed.source)!;
        if (feed.sync || !isQueue(buffer)) continue;
        evidence
          .node(consumer, buffer)
          .edge(call, feed)
          .pointer(nodePointer(buffer, 'config', 'dlq'));
        const fedAsync = g.in(buffer.id).some((e) => !e.sync);
        if (!hasDeadLetter(g, buffer)) problems.push(`${buffer.id} has no dead-letter queue`);
        else if (!fedAsync) problems.push(`${buffer.id} is not fed asynchronously`);
        else ok = true;
      }
    }
    if (!ok && problems.length === 0) {
      problems.push(`${sink.id} is not reached through a queue and a consumer`);
    }
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** jobs.scheduled (TR-08): a schedule with an asynchronous path to a compute or batch consumer. */
export const schedulerWorker: Check = ({ g }) => {
  const id = 'scheduler_worker';
  const schedulers = g.list().filter(isScheduler);
  if (schedulers.length === 0) return fail(id, new Evidence(), 'no scheduler in the design');
  for (const s of schedulers) {
    const consumers = [...reachable(g, s.id, (e) => !e.sync)]
      .map((n) => g.node(n)!)
      .filter(isConsumer);
    if (consumers.length > 0)
      return pass(id, new Evidence().node(s, consumers[0]).edge(...g.out(s.id)));
  }
  return fail(
    id,
    new Evidence().node(...schedulers),
    'no asynchronous path from a scheduler to a worker',
  );
};

/** integration.third_party (TR-05): every synchronous call into a third party has a timeout, retries with backoff and a circuit breaker. */
export const thirdPartyGuarded: Check = ({ g }) => {
  const id = 'third_party_guarded';
  const sinks = g.list().filter(isThirdParty);
  if (sinks.length === 0) return fail(id, new Evidence(), 'no third-party API in the design');
  const evidence = new Evidence();
  const problems: string[] = [];
  let calls = 0;
  for (const sink of sinks) {
    evidence.node(sink);
    for (const call of g.in(sink.id)) {
      const caller = g.node(call.source)!;
      if (!isCompute(caller)) continue;
      calls += 1;
      evidence.edge(call).node(caller);
      if (!call.sync) continue;
      evidence.pointer(...guardPointers(caller));
      const gaps = guardGaps(caller, sink);
      if (gaps.length > 0) problems.push(`${call.id} lacks ${gaps.join(', ')}`);
    }
  }
  if (calls === 0) return fail(id, evidence, 'no service of ours calls the third party');
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** ingest.stream: an entry writes into a stream that a consumer or a delivery target reads. */
export const streamIngestion: Check = ({ g }) => {
  const id = 'stream_ingestion';
  const entries = g.list().filter((n) => isPublicEntry(n) || isBatchSource(n));
  const fed = new Set(
    entries.flatMap((e) => [...reachable(g, e.id, (edge) => edge.deliversWrites)]),
  );
  for (const s of g.list().filter(isStream)) {
    if (!fed.has(s.id)) continue;
    const drain = g
      .out(s.id)
      .find((e) => isConsumer(g.node(e.target)!) || isSystemOfRecord(g.node(e.target)!));
    if (drain) return pass(id, new Evidence().node(s, g.node(drain.target)).edge(drain));
  }
  return fail(id, new Evidence(), 'no stream receives entry writes and feeds a consumer');
};

/** ingest.batch: a batch source with a path to a batch or compute consumer. */
export const batchIngestion: Check = ({ g }) => {
  const id = 'batch_ingestion';
  const sources = g.list().filter(isBatchSource);
  if (sources.length === 0) return fail(id, new Evidence(), 'no batch file source in the design');
  for (const s of sources) {
    const consumer = [...reachable(g, s.id)].map((n) => g.node(n)!).find(isConsumer);
    if (consumer) return pass(id, new Evidence().node(s, consumer).edge(...g.out(s.id)));
  }
  return fail(id, new Evidence().node(...sources), 'no consumer processes the batch files');
};

/** storage.warehouse: a warehouse receives writes from a consumer. */
export const warehouseLoad: Check = ({ g }) => {
  const id = 'warehouse_load';
  for (const w of g.list().filter(isWarehouse)) {
    const load = g.in(w.id).find((e) => e.deliversWrites && isConsumer(g.node(e.source)!));
    if (load) return pass(id, new Evidence().node(w, g.node(load.source)).edge(load));
  }
  return fail(id, new Evidence(), 'no warehouse is loaded by a consumer');
};

/**
 * durability.no_data_loss (TR-09), all four parts: every write path reaches a system of record or a durable buffer;
 * each buffer's retention is strictly greater than its worst drain time in every regime; consumed queues have a DLQ;
 * consumers of those buffers are idempotent; and every system of record is multi-AZ.
 */
export const noDataLoss: Check = ({ g, result }) => {
  const id = 'no_data_loss';
  if (!result) return fail(id, new Evidence(), 'needs a verified engine result for drain times');
  const evidence = new Evidence();
  const problems: string[] = [];

  const writePaths = durableWritePaths(g);
  for (const gap of writePaths.gaps) {
    problems.push(
      `writes from ${gap.entry.id} through ${gap.edge.id} never reach a durable store or buffer`,
    );
    evidence.edge(gap.edge).node(gap.entry);
  }
  const onWritePaths = writePaths.reached;

  const buffers = [...onWritePaths]
    .map((n) => g.node(n)!)
    .filter((n) => isBuffer(n) && !isDeadLetter(n));
  for (const b of buffers) {
    evidence.node(b);
    const drain = worstOverRegimes(result, (r) => r.queues[b.id]?.drainSec);
    if (drain !== undefined) {
      const retention = b.config['retentionSec'];
      evidence.pointer(nodePointer(b, 'config', 'retentionSec'));
      if (drain === 'unbounded')
        problems.push(`${b.id} never drains, so retention cannot cover it`);
      else if (typeof retention !== 'number' || !(retention > drain)) {
        problems.push(
          `${b.id} retention is not above its worst drain time of ${Math.ceil(drain)} s`,
        );
      }
    }
    const consumers = g
      .out(b.id)
      .map((e) => g.node(e.target)!)
      .filter(isConsumer);
    if (isQueue(b) && consumers.length > 0 && !hasDeadLetter(g, b)) {
      problems.push(`${b.id} has no dead-letter queue`);
      evidence.pointer(nodePointer(b, 'config', 'dlq'));
    }
    for (const c of consumers) {
      if (c.policies.idempotent !== true) {
        problems.push(`${c.id} consumes ${b.id} but is not idempotent`);
        evidence.node(c).pointer(nodePointer(c, 'policies', 'idempotent'));
      }
    }
  }
  for (const s of g.list().filter((n) => isStore(n) && isSystemOfRecord(n))) {
    if (!isMultiAz(s)) {
      problems.push(`${s.id} is a system of record in a single availability zone`);
      evidence.node(s).pointer(nodePointer(s, 'config', zoneSetting(s)));
    }
  }
  if (buffers.length === 0 && problems.length === 0) {
    return fail(id, evidence, 'no durable queue or stream on the write paths');
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** tenancy.isolation (TR-11): an explicit isolation model on the data tier, and a tenant key on pooled data. */
export const tenantIsolation: Check = ({ g }) => {
  const id = 'tenant_isolation';
  const declared = g.list().filter((n) => typeof n.config['isolation'] === 'string');
  const stores = declared.filter(isStore);
  if (stores.length === 0)
    return fail(id, new Evidence(), 'no data store declares a tenant isolation model');
  const evidence = new Evidence().node(...declared);
  const problems: string[] = [];
  for (const n of declared.filter((x) => isStore(x) || isDistributedCache(x))) {
    evidence.pointer(nodePointer(n, 'config', 'isolation'));
    const pooled = n.config['isolation'] === 'pool' || n.config['isolation'] === 'bridge';
    if (pooled && !(typeof n.config['tenantKey'] === 'string' && n.config['tenantKey'] !== '')) {
      problems.push(`${n.id} pools tenants without a tenant key`);
    }
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** tenancy.rate_limiting (TR-11): usage plans or API keys on the gateway, or a rate limiter, on every public path. */
export const tenantRateLimits: Check = ({ g }) => {
  const id = 'tenant_rate_limits';
  const trails = entryToCompute(g);
  if (trails.length === 0)
    return fail(id, new Evidence(), 'no public entry path reaches a service');
  const evidence = new Evidence();
  const open: string[] = [];
  for (const trail of trails) {
    const nodes = trail.map((e) => g.node(e.target)!);
    const limiter = nodes.find(
      (n) =>
        (isGateway(n) && (n.config['usagePlans'] === true || n.config['apiKeys'] === true)) ||
        n.spec.variant === 'limiter.rate',
    );
    if (limiter) evidence.node(limiter).pointer(nodePointer(limiter, 'config', 'usagePlans'));
    else open.push(trail.map((e) => e.id).join(' → '));
  }
  return open.length > 0
    ? fail(id, evidence, `no per-tenant limit on ${open.join('; ')}`)
    : pass(id, evidence);
};

/** billing.usage_metering (TR-12): events → stream → consumer → durable store. */
export const usageMetering: Check = ({ g }) => {
  const id = 'usage_metering';
  for (const s of g.list().filter(isStream)) {
    const produced = g.in(s.id).find((e) => !e.sync && isCompute(g.node(e.source)!));
    if (!produced) continue;
    for (const read of g.out(s.id)) {
      const consumer = g.node(read.target)!;
      if (!isConsumer(consumer)) continue;
      const store = g
        .out(consumer.id)
        .find((e) => e.deliversWrites && isSystemOfRecord(g.node(e.target)!));
      if (store) {
        return pass(
          id,
          new Evidence().node(s, consumer, g.node(store.target)).edge(produced, read, store),
        );
      }
    }
  }
  return fail(id, new Evidence(), 'no usage stream feeds an aggregation that stores the totals');
};

/** availability.high (TR-14): two zones, multi-AZ stateful tiers and two or more replicas per stateless tier. */
export const highAvailability: Check = ({ g, doc }) => {
  const id = 'high_availability';
  const evidence = new Evidence().pointer('/settings/availabilityZones');
  const problems: string[] = [];
  if (doc.settings.availabilityZones < 2)
    problems.push('the project runs in one availability zone');
  for (const n of g.list()) {
    if (isStatefulTier(n)) {
      evidence.node(n);
      if (!isMultiAz(n)) {
        problems.push(`${n.id} is a single-AZ stateful tier`);
        evidence.pointer(nodePointer(n, 'config', zoneSetting(n)));
      }
    } else if (isStatelessInstanceTier(n)) {
      evidence.node(n);
      if ((replicasOf(n) ?? 1) < 2) {
        problems.push(`${n.id} runs fewer than two replicas`);
        evidence.pointer(nodePointer(n, 'config', 'replicas'));
      }
    }
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** search.full_text: a search index queried by a service. */
export const searchIndex: Check = ({ g }) => {
  const id = 'search_index';
  for (const s of g.list().filter(isSearch)) {
    const query = g.in(s.id).find((e) => isCompute(g.node(e.source)!));
    if (query) return pass(id, new Evidence().node(s, g.node(query.source)).edge(query));
  }
  return fail(id, new Evidence(), 'no search index is queried by a service');
};

/** media.storage: object storage served through a CDN or written by an entry or a service. */
export const mediaStorage: Check = ({ g }) => {
  const id = 'media_storage';
  for (const s of g.list().filter(isObjectStorage)) {
    const use = g
      .in(s.id)
      .find(
        (e) =>
          isCdn(g.node(e.source)!) ||
          (e.deliversWrites && (isCompute(g.node(e.source)!) || isPublicEntry(g.node(e.source)!))),
      );
    if (use) return pass(id, new Evidence().node(s, g.node(use.source)).edge(use));
  }
  return fail(id, new Evidence(), 'no object storage serves or receives media');
};

/** workflow.approvals: a workflow orchestrator started by a service. */
export const workflowOrchestration: Check = ({ g }) => {
  const id = 'workflow_orchestration';
  for (const w of g.list().filter(isWorkflow)) {
    const start = g.in(w.id).find((e) => isCompute(g.node(e.source)!));
    if (start) return pass(id, new Evidence().node(w, g.node(start.source)).edge(start));
  }
  return fail(id, new Evidence(), 'no workflow orchestrator is started by a service');
};

/** inventory.reservation (TR-02, TR-04): synchronous writes into a strongly consistent store. */
export const strongReservationWrites: Check = ({ g }) => {
  const id = 'strong_reservation_writes';
  const evidence = new Evidence();
  for (const e of g.edges) {
    const source = g.node(e.source)!;
    const target = g.node(e.target)!;
    if (
      e.sync &&
      e.deliversWrites &&
      isCompute(source) &&
      isStore(target) &&
      isStronglyConsistentStore(target)
    ) {
      evidence
        .edge(e)
        .node(source, target)
        .pointer(nodePointer(target, 'config', 'readConsistency'));
    }
  }
  return evidence.toJSON().edgeIds.length > 0
    ? pass(id, evidence)
    : fail(id, evidence, 'no synchronous write reaches a strongly consistent store');
};

/** edge.admission_control (TR-02): a limiter, WAF or gateway throttling before the first service on every public path. */
export const edgeAdmissionControl: Check = ({ g }) => {
  const id = 'edge_admission_control';
  const trails = entryToCompute(g);
  if (trails.length === 0)
    return fail(id, new Evidence(), 'no public entry path reaches a service');
  const evidence = new Evidence();
  const open: string[] = [];
  for (const trail of trails) {
    const guard = trail
      .map((e) => g.node(e.target)!)
      .find((n) => isLimiter(n) || isFilter(n) || isGateway(n));
    if (guard) evidence.node(guard).edge(trail[0]!);
    else open.push(trail.map((e) => e.id).join(' → '));
  }
  return open.length > 0
    ? fail(id, evidence, `no admission control on ${open.join('; ')}`)
    : pass(id, evidence);
};

/** billing.subscriptions: a schedule runs a worker that records billing state or charges the provider. */
export const scheduledBilling: Check = ({ g }) => {
  const id = 'scheduled_billing';
  for (const s of g.list().filter(isScheduler)) {
    for (const w of [...reachable(g, s.id, (e) => !e.sync)]
      .map((n) => g.node(n)!)
      .filter(isCompute)) {
      const effect = g
        .out(w.id)
        .find(
          (e) =>
            isPaymentSink(g.node(e.target)!) ||
            (e.deliversWrites && isSystemOfRecord(g.node(e.target)!)),
        );
      if (effect) return pass(id, new Evidence().node(s, w, g.node(effect.target)).edge(effect));
    }
  }
  return fail(id, new Evidence(), 'no scheduled worker records renewals or charges');
};

/** integration.webhooks: a service → queue with DLQ → worker → third party. */
export const outboundWebhooks: Check = ({ g }) => {
  const id = 'outbound_webhooks';
  for (const q of g.list().filter((n) => isQueue(n) && !isDeadLetter(n))) {
    const produced = g.in(q.id).find((e) => !e.sync && isCompute(g.node(e.source)!));
    if (!produced || !hasDeadLetter(g, q)) continue;
    for (const read of g.out(q.id)) {
      const worker = g.node(read.target)!;
      if (!isCompute(worker)) continue;
      const call = g.out(worker.id).find((e) => isThirdParty(g.node(e.target)!));
      if (call) {
        return pass(
          id,
          new Evidence().node(q, worker, g.node(call.target)).edge(produced, read, call),
        );
      }
    }
  }
  return fail(id, new Evidence(), 'no queue with a DLQ delivers to a third party through a worker');
};

// ── Trait rules without a capability of their own ─────────────────────────────────────────────

/** TR-01: a durable buffer levels the write path. */
export const writesBuffered: Check = ({ g }) => {
  const id = 'writes_buffered';
  for (const b of g.list().filter((n) => isBuffer(n) && !isDeadLetter(n))) {
    const into = g.in(b.id).find((e) => !e.sync && e.deliversWrites);
    const drain = g.out(b.id).find((e) => isConsumer(g.node(e.target)!));
    if (into && drain)
      return pass(id, new Evidence().node(b, g.node(drain.target)).edge(into, drain));
  }
  return fail(id, new Evidence(), 'no queue or stream levels the write path');
};

/** TR-02: admission control at the edge and strongly consistent (conditional) inventory writes. */
export const flashSaleEdge: Check = (ctx) =>
  all('flash_sale_edge', [edgeAdmissionControl(ctx), strongReservationWrites(ctx)]);

/** TR-03 (SHOULD): cached reads before the stores and autoscaling on public services. */
export const flashSaleReadiness: Check = ({ g }) => {
  const id = 'flash_sale_readiness';
  const evidence = new Evidence();
  const problems: string[] = [];
  const caches = g.list().filter((n) => isDistributedCache(n) || isCdn(n));
  if (caches.length === 0) problems.push('no cache or CDN in front of the stores');
  evidence.node(...caches);
  for (const trail of entryToCompute(g)) {
    const service = g.node(trail[trail.length - 1]!.target)!;
    evidence.node(service);
    if (isInstancePool(service) && !service.policies.autoscaling) {
      problems.push(`${service.id} has no autoscaling for the sale peak`);
      evidence.pointer(nodePointer(service, 'policies', 'autoscaling'));
    }
  }
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** TR-04: idempotent payment callers, strongly consistent order state, and an outbox or saga across steps. */
export const paymentIntegrity: Check = ({ g }) => {
  const id = 'payment_integrity';
  const sinks = g.list().filter(isPaymentSink);
  if (sinks.length === 0) return fail(id, new Evidence(), 'no payment provider in the design');
  const evidence = new Evidence();
  const problems: string[] = [];
  for (const sink of sinks) {
    for (const call of g.in(sink.id)) {
      const caller = g.node(call.source)!;
      evidence
        .node(sink, caller)
        .edge(call)
        .pointer(nodePointer(caller, 'policies', 'idempotent'));
      if (caller.policies.idempotent !== true)
        problems.push(`${caller.id} calls ${sink.id} without idempotency`);
      const order = orderStore(g, caller);
      if (order) evidence.node(order.store);
      else problems.push(`no strongly consistent store holds the state behind ${call.id}`);
    }
  }
  const steps = g.list().filter((n) => isWorkflow(n) || (isBuffer(n) && !isDeadLetter(n)));
  if (steps.length === 0)
    problems.push('no saga orchestrator or outbox queue across the payment steps');
  evidence.node(...steps);
  return problems.length > 0 ? fail(id, evidence, problems.join('; ')) : pass(id, evidence);
};

/** TR-06 (SHOULD): third parties are called by consumers of a durable buffer. */
export const thirdPartyAsync: Check = ({ g }) => {
  const id = 'third_party_async';
  const sinks = g.list().filter(isThirdParty);
  if (sinks.length === 0) return notApplicable(id, 'no third-party API in the design');
  const evidence = new Evidence();
  const sync: string[] = [];
  for (const sink of sinks) {
    for (const call of g.in(sink.id)) {
      const caller = g.node(call.source)!;
      if (!isCompute(caller)) continue;
      evidence.edge(call).node(caller, sink);
      if (!g.in(caller.id).some((e) => !e.sync && isBuffer(g.node(e.source)!))) sync.push(call.id);
    }
  }
  return sync.length > 0
    ? fail(id, evidence, `called inline, not through a queue: ${sync.join(', ')}`)
    : pass(id, evidence);
};

/** TR-10: the batch window check passes in every regime, for the warehouse and for whatever a queue or stream feeds. */
export const batchWindow: Check = ({ doc, g, result }) => {
  const id = 'batch_window';
  if (!doc.workload.batch) return notApplicable(id, 'no batch workload');
  if (!result) return fail(id, new Evidence(), 'needs a verified engine result');
  const evidence = new Evidence().pointer('/workload/batch');
  const windows = g
    .list()
    .filter((n) => n.archetype === 'batch.window' || n.archetype?.startsWith('buffer.'));
  let checked = 0;
  const late: string[] = [];
  for (const n of windows) {
    const worst = worstOverRegimes(result, (r) => {
      const u =
        r.nodes[n.id]?.utilisation[n.archetype === 'batch.window' ? 'records' : 'batchWindow'];
      return typeof u === 'number' || u === 'unbounded' ? u : undefined;
    });
    if (worst === undefined) continue;
    checked += 1;
    evidence.node(n);
    if (worst === 'unbounded' || worst > HEALTHY_LIMIT) late.push(n.id);
  }
  if (checked === 0)
    return notApplicable(id, 'the engine has no batch-window capacity for these nodes');
  return late.length > 0
    ? fail(id, evidence, `the batch misses its window at ${late.join(', ')}`)
    : pass(id, evidence);
};

/** TR-11: an isolation model and per-tenant limits. */
export const tenantIsolationAndLimits: Check = (ctx) =>
  all('tenant_isolation_and_limits', [tenantIsolation(ctx), tenantRateLimits(ctx)]);

/** TR-13 (SHOULD): per-tenant limits, or siloed tiers for the noisiest tenants. */
export const noisyNeighborControls: Check = (ctx) => {
  const id = 'noisy_neighbor_controls';
  const limits = tenantRateLimits(ctx);
  if (limits.status === 'pass') return { ...limits, predicateId: id };
  const silos = ctx.g
    .list()
    .filter(
      (n) => isStore(n) && (n.config['isolation'] === 'silo' || n.config['isolation'] === 'bridge'),
    );
  return silos.length > 0
    ? pass(id, new Evidence().node(...silos))
    : fail(id, new Evidence().merge(limits), 'no per-tenant limits and no siloed tier');
};

/** TR-15 (SHOULD): reads to each database go through a cache, read replicas or a CDN. */
export const readsOffloaded: Check = ({ g }) => {
  const id = 'reads_offloaded';
  const evidence = new Evidence();
  if (g.list().some(isCdn)) evidence.node(...g.list().filter(isCdn));
  const direct: string[] = [];
  for (const db of g.list().filter(isDatabase)) {
    const reads = g.in(db.id).filter((e) => e.carriesReads);
    if (reads.length === 0) continue;
    const cached = reads.some((e) => isDistributedCache(g.node(e.source)!));
    const replicas = typeof db.config['readReplicas'] === 'number' && db.config['readReplicas'] > 0;
    evidence.node(db);
    if (!cached && !replicas) direct.push(db.id);
  }
  return direct.length > 0 && !g.list().some(isCdn)
    ? fail(id, evidence, `reads reach ${direct.join(', ')} directly`)
    : pass(id, evidence);
};

/** TR-16 (MUST NOT): eventual-only reads of strongly consistent data. `pass` = the rule is kept. */
export const noEventualReads: Check = ({ g }) => {
  const id = 'no_eventual_reads';
  const evidence = new Evidence();
  const eventual: string[] = [];
  for (const n of g.list()) {
    const read = g.in(n.id).some((e) => e.carriesReads);
    if (!read) continue;
    if (isKeyValue(n) && n.config['readConsistency'] !== 'strong') {
      eventual.push(`${n.id} reads are eventually consistent`);
      evidence.node(n).pointer(nodePointer(n, 'config', 'readConsistency'));
    } else if (
      isRelational(n) &&
      typeof n.config['readReplicas'] === 'number' &&
      n.config['readReplicas'] > 0
    ) {
      eventual.push(`${n.id} serves reads from asynchronous replicas`);
      evidence.node(n).pointer(nodePointer(n, 'config', 'readReplicas'));
    } else if (isDistributedCache(n) && n.config['readFromReplica'] === true) {
      eventual.push(`${n.id} reads from cache replicas`);
      evidence.node(n).pointer(nodePointer(n, 'config', 'readFromReplica'));
    }
  }
  return eventual.length > 0 ? fail(id, evidence, eventual.join('; ')) : pass(id, evidence);
};

/** TR-17 (SHOULD): spiky, low-baseline services are serverless (or the break-even has been checked). */
export const serverlessConsidered: Check = ({ g }) => {
  const id = 'serverless_considered';
  const services = entryToCompute(g).map((trail) => g.node(trail[trail.length - 1]!.target)!);
  if (services.length === 0) return notApplicable(id, 'no public service');
  const provisioned = [...new Set(services.filter((n) => !isServerlessPool(n)))];
  return provisioned.length > 0
    ? fail(
        id,
        new Evidence().node(...provisioned),
        `evaluate serverless for ${provisioned.map((n) => n.id).join(', ')} (engine break-even, COST-04)`,
      )
    : pass(id, new Evidence().node(...services));
};

/** TR-18 (MUST NOT): a queue-backed write on the synchronous confirmation path into the payment provider. */
export const syncConfirmationPath: Check = ({ g }) => {
  const id = 'sync_confirmation_path';
  const sinks = g.list().filter(isPaymentSink);
  if (sinks.length === 0) return notApplicable(id, 'no payment provider in the design');
  const evidence = new Evidence();
  const queued: string[] = [];
  for (const sink of sinks) {
    for (const call of g.in(sink.id)) {
      evidence.edge(call).node(sink, g.node(call.source)).pointer(edgePointer(call, 'mode'));
      if (!call.sync || !syncFromEntry(g, call.source)) queued.push(call.id);
    }
  }
  return queued.length > 0
    ? fail(
        id,
        evidence,
        `a queue or asynchronous hop sits on the payment path to ${queued.join(', ')}`,
      )
    : pass(id, evidence);
};

/** TR-19 (SHOULD): large payloads in object storage, references through the buffers. */
export const claimCheck: Check = ({ g }) => {
  const id = 'claim_check';
  const stored = g
    .list()
    .filter((n) => isObjectStorage(n) && g.in(n.id).some((e) => e.deliversWrites));
  const buffers = g.list().filter((n) => isBuffer(n) && !isDeadLetter(n));
  return stored.length > 0 && buffers.length > 0
    ? pass(id, new Evidence().node(...stored, ...buffers))
    : fail(
        id,
        new Evidence().node(...buffers),
        'payloads are not kept in object storage beside the messages',
      );
};

/** TR-20 (SHOULD): no hot partition above 95 % in any regime. */
export const hotKeysMitigated: Check = ({ g, result }) => {
  const id = 'hot_keys_mitigated';
  const hot = g
    .list()
    .filter(
      (n) =>
        isKeyValue(n) && typeof n.config['hotKeyShare'] === 'number' && n.config['hotKeyShare'] > 0,
    );
  if (hot.length === 0) return pass(id, new Evidence(), 'no hot-key share declared');
  if (!result) return fail(id, new Evidence().node(...hot), 'needs a verified engine result');
  const evidence = new Evidence();
  const over: string[] = [];
  for (const n of hot) {
    evidence.node(n);
    for (const [regime, r] of Object.entries(result.regimes)) {
      for (const dim of ['hotPartitionReads', 'hotPartitionWrites']) {
        const u = r.nodes[n.id]?.utilisation[dim];
        if (u === 'unbounded' || (typeof u === 'number' && u > HEALTHY_LIMIT)) {
          over.push(`${n.id} ${dim} in ${regime}`);
          evidence.pointer(`/regimes/${regime}/nodes/${n.id}/utilisation/${dim}`);
        }
      }
    }
  }
  return over.length > 0
    ? fail(id, evidence, `hot partitions above 95 %: ${over.join(', ')}`)
    : pass(id, evidence);
};
