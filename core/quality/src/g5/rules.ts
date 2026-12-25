import type {
  ArchitectureDoc,
  Bundles,
  ChecklistRule,
  Counterfactual,
  PolicyContext,
  ValidResult,
} from '@systemcraft/domain';
import {
  type DesignGraph,
  entriesWithoutDurableWrites,
  entryToCompute,
  gatewayEligibility,
  guardGaps,
  hasDeadLetter,
  isBuffer,
  isCompute,
  isConsumer,
  isDatabase,
  isDeadLetter,
  isDistributedCache,
  isFilter,
  isGateway,
  isInstancePool,
  isKeyValue,
  isLimiter,
  isLoadBalancer,
  isMultiAz,
  isPublicEntry,
  isQueue,
  isRelational,
  isServerlessPool,
  isStatefulTier,
  isStatelessInstanceTier,
  isStore,
  isSystemOfRecord,
  isThirdParty,
  replicasOf,
  syncFromEntry,
  tenantRateLimits,
} from '@systemcraft/knowledge';

// G5 rule predicates (A§10.4.6, module 10 §2.7): structural checks over (doc, result, policy) that return one hit per
// offending site. Thresholds come from checklist.json and are quoted in every message (D-23). COST-04 and COST-06 read
// the caller's counterfactuals (quality never runs the engine, A§4.4); P1 rules return nothing in the core release.

export interface Hit {
  nodeIds: string[];
  detail: string;
}

export interface RuleContext {
  doc: ArchitectureDoc;
  result: ValidResult;
  policy: PolicyContext;
  bundles: Bundles;
  g: DesignGraph;
  rule: ChecklistRule;
  counterfactuals: readonly Counterfactual[];
}

export type RuleCheck = (ctx: RuleContext) => Hit[];

const threshold = (ctx: RuleContext, key: string, fallback: number): number =>
  ctx.rule.thresholds?.[key] ?? fallback;
const pct = (share: number) => `${Math.round(share * 100)} %`;
const hasTrait = (ctx: RuleContext, trait: string) => ctx.policy.traits.includes(trait);
const regimes = (result: ValidResult) => Object.entries(result.regimes);

/** The largest value of a utilisation dimension over every regime (`unbounded` wins). */
function worstUtilisation(result: ValidResult, nodeId: string, dims: readonly string[]) {
  let worst: number | 'unbounded' | undefined;
  let where = '';
  for (const [regime, r] of regimes(result)) {
    for (const dim of dims) {
      const u = r.nodes[nodeId]?.utilisation[dim];
      if (u === undefined) continue;
      if (u === 'unbounded') return { worst: 'unbounded' as const, where: `${dim} in ${regime}` };
      if (worst === undefined || (worst !== 'unbounded' && u > worst)) {
        worst = u;
        where = `${dim} in ${regime}`;
      }
    }
  }
  return { worst, where };
}

const over = (value: number | 'unbounded' | undefined, limit: number) =>
  value === 'unbounded' || (typeof value === 'number' && value > limit);
const shown = (value: number | 'unbounded') => (value === 'unbounded' ? 'unbounded' : pct(value));

export const RULES: Readonly<Record<string, RuleCheck>> = {
  // ── Reliability ──────────────────────────────────────────────────────────────────────────────
  stateful_single_az: ({ g }) =>
    g
      .list()
      .filter((n) => isStatefulTier(n) && !isMultiAz(n))
      .map((n) => ({
        nodeIds: [n.id],
        detail: `${n.id} is a stateful tier with one instance or in a single availability zone`,
      })),

  queue_without_dlq: ({ g }) =>
    g
      .list()
      .filter(
        (n) =>
          isQueue(n) &&
          !isDeadLetter(n) &&
          g.out(n.id).some((e) => isConsumer(g.node(e.target)!)) &&
          !hasDeadLetter(g, n),
      )
      .map((n) => ({
        nodeIds: [n.id],
        detail: `${n.id} is consumed but has no dead-letter queue`,
      })),

  unguarded_external_call: ({ g }) =>
    g.edges.flatMap((e) => {
      const caller = g.node(e.source)!;
      const sink = g.node(e.target)!;
      if (!e.sync || !isThirdParty(sink) || !isCompute(caller)) return [];
      const gaps = guardGaps(caller, sink);
      return gaps.length > 0
        ? [
            {
              nodeIds: [caller.id, sink.id],
              detail: `${caller.id} calls ${sink.id} without ${gaps.join(', ')}`,
            },
          ]
        : [];
    }),

  consumer_not_idempotent: ({ g }) => {
    const consumers = new Map<string, string>();
    for (const e of g.edges) {
      const source = g.node(e.source)!;
      const target = g.node(e.target)!;
      if (!e.sync && isBuffer(source) && !isDeadLetter(source) && isConsumer(target)) {
        if (target.policies.idempotent !== true && !consumers.has(target.id))
          consumers.set(target.id, source.id);
      }
    }
    return [...consumers].map(([consumer, buffer]) => ({
      nodeIds: [consumer],
      detail: `${consumer} consumes ${buffer} asynchronously but is not idempotent`,
    }));
  },

  single_az_setting: (ctx) =>
    hasTrait(ctx, 'high_availability') && ctx.doc.settings.availabilityZones < 2
      ? [
          {
            nodeIds: [],
            detail: 'the project uses one availability zone while high availability is required',
          },
        ]
      : [],

  stateless_single_replica: (ctx) =>
    hasTrait(ctx, 'high_availability')
      ? ctx.g
          .list()
          .filter((n) => isStatelessInstanceTier(n) && (replicasOf(n) ?? 1) < 2)
          .map((n) => ({
            nodeIds: [n.id],
            detail: `${n.id} runs fewer than two replicas under high availability`,
          }))
      : [],

  // ── Scalability ──────────────────────────────────────────────────────────────────────────────
  reads_without_cache: (ctx) => {
    const limit = threshold(ctx, 'readShare', 0.7);
    const share = ctx.doc.workload.readShare;
    if (share < limit) return [];
    return ctx.g
      .list()
      .filter((db) => {
        if (!isDatabase(db)) return false;
        const reads = ctx.g.in(db.id).filter((e) => e.carriesReads);
        return (
          reads.some((e) => isCompute(ctx.g.node(e.source)!)) &&
          !reads.some((e) => isDistributedCache(ctx.g.node(e.source)!))
        );
      })
      .map((db) => ({
        nodeIds: [db.id],
        detail: `${db.id} serves reads directly at a read share of ${pct(share)} (threshold: ${pct(limit)}) with no cache before it`,
      }));
  },

  burst_sync_writes: (ctx) => {
    const limit = threshold(ctx, 'burstMultiplier', 3);
    const multiplier = ctx.doc.workload.peak?.multiplier ?? 1;
    if (multiplier < limit) return [];
    const stores = new Set<string>();
    for (const e of ctx.g.edges) {
      const target = ctx.g.node(e.target)!;
      if (
        e.sync &&
        e.deliversWrites &&
        isCompute(ctx.g.node(e.source)!) &&
        isStore(target) &&
        isSystemOfRecord(target) &&
        syncFromEntry(ctx.g, e.source)
      ) {
        stores.add(target.id);
      }
    }
    return [...stores].map((id) => ({
      nodeIds: [id],
      detail: `a ${multiplier}× burst (threshold: ${limit}×) reaches ${id}'s writes synchronously`,
    }));
  },

  functions_without_proxy: ({ g }) =>
    g.edges
      .filter((e) => {
        const source = g.node(e.source)!;
        const target = g.node(e.target)!;
        // D-47: a proxy is its own component, so a function behind one has no direct edge to the database.
        return e.sync && isServerlessPool(source) && isRelational(target);
      })
      .map((e) => ({
        nodeIds: [e.source, e.target],
        detail: `functions in ${e.source} call ${e.target} without a connection proxy`,
      })),

  hot_partition: (ctx) => {
    const limit = threshold(ctx, 'hotPartitionUtilisation', 0.95);
    return ctx.g
      .list()
      .filter(isKeyValue)
      .flatMap((n) => {
        const { worst, where } = worstUtilisation(ctx.result, n.id, [
          'hotPartitionReads',
          'hotPartitionWrites',
        ]);
        return over(worst, limit) && worst !== undefined
          ? [
              {
                nodeIds: [n.id],
                detail: `${n.id} hot partition at ${shown(worst)} (${where}; threshold: ${pct(limit)})`,
              },
            ]
          : [];
      });
  },

  autoscaling_at_max: ({ g, result }) =>
    g.list().flatMap((n) => {
      const max = n.policies.autoscaling?.max;
      if (max === undefined) return [];
      const pinned = regimes(result).filter(
        ([, r]) => (r.nodes[n.id]?.effectiveReplicas ?? 0) >= max,
      );
      return pinned.length > 0
        ? [
            {
              nodeIds: [n.id],
              detail: `${n.id} autoscaling is pinned at its maximum of ${max} in ${pinned.map(([k]) => k).join(', ')}`,
            },
          ]
        : [];
    }),

  replicas_without_lb: ({ g }) => {
    const hits: Hit[] = [];
    for (const n of g.list()) {
      if (!isCompute(n) || !isInstancePool(n) || (replicasOf(n) ?? 1) < 2) continue;
      const callers = g.in(n.id).filter((e) => e.sync);
      if (callers.length > 0 && !callers.some((e) => isLoadBalancer(g.node(e.source)!))) {
        hits.push({
          nodeIds: [n.id],
          detail: `${n.id} runs ${replicasOf(n)} replicas with no load balancer in front`,
        });
      }
    }
    for (const lb of g.list().filter(isLoadBalancer)) {
      const targets = g.out(lb.id).map((e) => g.node(e.target)!);
      if (
        targets.length === 1 &&
        isInstancePool(targets[0]!) &&
        (replicasOf(targets[0]!) ?? 1) < 2
      ) {
        hits.push({
          nodeIds: [lb.id, targets[0]!.id],
          detail: `${lb.id} balances a single target, ${targets[0]!.id}`,
        });
      }
    }
    return hits;
  },

  function_concurrency_limit: (ctx) => {
    const limit = threshold(ctx, 'concurrencyUtilisation', 1);
    return ctx.g
      .list()
      .filter(isServerlessPool)
      .flatMap((n) => {
        const { worst, where } = worstUtilisation(ctx.result, n.id, [
          'concurrency',
          'accountConcurrency',
        ]);
        return over(worst, limit) && worst !== undefined
          ? [
              {
                nodeIds: [n.id],
                detail: `${n.id} needs ${shown(worst)} of its concurrency limit (${where})`,
              },
            ]
          : [];
      });
  },

  db_connections_exceeded: (ctx) => {
    const limit = threshold(ctx, 'connectionUtilisation', 1);
    return ctx.g
      .list()
      .filter(isRelational)
      .flatMap((n) => {
        const { worst, where } = worstUtilisation(ctx.result, n.id, ['connections']);
        return over(worst, limit) && worst !== undefined
          ? [
              {
                nodeIds: [n.id],
                detail: `${n.id} connections at ${shown(worst)} of max_connections (${where})`,
              },
            ]
          : [];
      });
  },

  // ── Performance ──────────────────────────────────────────────────────────────────────────────
  deep_sync_chain: (ctx) => {
    const maxHops = threshold(ctx, 'maxSyncHops', 5);
    const share = threshold(ctx, 'hopShareOfTarget', 0.5);
    const target = ctx.doc.constraints.maxLatencyMs;
    const hits: Hit[] = [];
    const active = ctx.result.regimes.baseline.latency.paths.filter((p) => p.active);
    // One finding for the deepest chain, so a design with several deep paths is not counted several times.
    const deepest = active.reduce<(typeof active)[number] | null>(
      (best, p) => (best === null || p.edgeIds.length > best.edgeIds.length ? p : best),
      null,
    );
    if (deepest && deepest.edgeIds.length > maxHops) {
      hits.push({
        nodeIds: deepest.nodeIds,
        detail: `the deepest synchronous chain (${deepest.pathId}) has ${deepest.edgeIds.length} hops (threshold: ${maxHops})`,
      });
    }
    const slow = new Set<string>();
    for (const path of active) {
      for (const hop of path.hops) {
        if (typeof hop.ms === 'number' && hop.ms > share * target && !slow.has(hop.nodeId)) {
          slow.add(hop.nodeId);
          hits.push({
            nodeIds: [hop.nodeId],
            detail: `${hop.nodeId} takes more than ${pct(share)} of the ${target} ms latency target on one hop`,
          });
        }
      }
    }
    return hits;
  },

  low_headroom_at_1x: (ctx) => {
    const healthy = threshold(ctx, 'healthyUtilisation', 0.7);
    return Object.entries(ctx.result.regimes.baseline.nodes)
      .filter(([, m]) => m.health === 'warning' || m.health === 'critical')
      .map(([id, m]) => ({
        nodeIds: [id],
        detail: `${id} is ${m.health} at 1×${typeof m.rho === 'number' ? ` (${pct(m.rho)} utilisation; Healthy is below ${pct(healthy)})` : ''}`,
      }));
  },

  // ── Cost ─────────────────────────────────────────────────────────────────────────────────────
  budget_headroom: (ctx) => {
    if (ctx.result.cost.status !== 'AVAILABLE') return [];
    const headroom = threshold(ctx, 'minHeadroom', 0.1);
    const budget = ctx.doc.constraints.monthlyBudgetUsd * 1_000_000;
    const total = ctx.result.cost.totalMicroUsd;
    if (total > budget) {
      return [
        {
          nodeIds: [],
          detail: `the monthly cost is over the budget (threshold: at least ${pct(headroom)} headroom)`,
        },
      ];
    }
    return total > budget * (1 - headroom)
      ? [{ nodeIds: [], detail: `less than ${pct(headroom)} of the monthly budget is left` }]
      : [];
  },

  underutilised: (ctx) => {
    const floor = threshold(ctx, 'minUtilisation', 0.2);
    return ctx.g.list().flatMap((n) => {
      if (n.variant?.elasticity !== 'fixed' || !(n.spec.tier ?? n.variant.defaultTier)) return [];
      let peak = 0;
      for (const [, r] of regimes(ctx.result)) {
        const rho = r.nodes[n.id]?.rho;
        if (rho === 'unbounded') return [];
        if (typeof rho === 'number') peak = Math.max(peak, rho);
        else return [];
      }
      return peak < floor
        ? [
            {
              nodeIds: [n.id],
              detail: `${n.id} stays below ${pct(floor)} utilisation in every regime (peak ${pct(peak)})`,
            },
          ]
        : [];
    });
  },

  graviton_available: ({ g }) =>
    g
      .list()
      .filter((n) => isCompute(n) && n.config['arch'] === 'x86')
      .map((n) => ({
        nodeIds: [n.id],
        detail: `${n.id} runs on x86; a Graviton (arm64) equivalent exists`,
      })),

  serverless_cheaper: ({ counterfactuals }) =>
    counterfactuals
      .filter(
        (c) =>
          c.ruleId === 'COST-04' &&
          c.alternativeMicroUsd !== null &&
          c.alternativeMicroUsd < c.currentMicroUsd,
      )
      .map((c) => ({
        nodeIds: [c.nodeId],
        detail: `the engine break-even favours Lambda for ${c.nodeId} (priced run ${c.alternativeRunId})`,
      })),

  rest_without_rest_features: ({ g }) =>
    g
      .list()
      .filter((n) => {
        const c = n.config;
        return (
          n.spec.variant === 'apiGateway.rest' &&
          c['usagePlans'] !== true &&
          c['apiKeys'] !== true &&
          c['requestValidation'] !== true &&
          !(typeof c['cacheGB'] === 'number' && c['cacheGB'] > 0)
        );
      })
      .map((n) => ({
        nodeIds: [n.id],
        detail: `${n.id} is a REST API that uses no REST-only feature`,
      })),

  ddb_provisioned_cheaper: ({ counterfactuals }) =>
    counterfactuals
      .filter(
        (c) =>
          c.ruleId === 'COST-06' &&
          c.alternativeMicroUsd !== null &&
          c.alternativeMicroUsd < c.currentMicroUsd,
      )
      .map((c) => ({
        nodeIds: [c.nodeId],
        detail: `the engine prices provisioned capacity below on-demand for ${c.nodeId} (priced run ${c.alternativeRunId})`,
      })),

  nat_without_endpoints: () => [],

  gateway_to_alb: ({ g, policy }) =>
    gatewayEligibility(g, policy)
      .filter((gw) => gw.eligible)
      .map((gw) => ({
        nodeIds: [gw.nodeId],
        detail: `${gw.nodeId} charges per request and caps throughput at its quota, and an ALB-only entry is eligible; compare apigw_to_alb and claim savings only from a priced run`,
      })),

  // ── Security ─────────────────────────────────────────────────────────────────────────────────
  public_entry_unprotected: ({ g }) =>
    entryToCompute(g)
      .filter(
        (trail) =>
          !trail.some((e) => {
            const n = g.node(e.target)!;
            return isLimiter(n) || isFilter(n) || isGateway(n);
          }),
      )
      .map((trail) => ({
        nodeIds: [trail[0]!.source, trail[trail.length - 1]!.target],
        detail: `${trail[0]!.source} reaches ${trail[trail.length - 1]!.target} with no WAF, gateway or rate limiter`,
      })),

  client_to_datastore: ({ g }) =>
    g.edges
      .filter((e) => isPublicEntry(g.node(e.source)!) && isDatabase(g.node(e.target)!))
      .map((e) => ({
        nodeIds: [e.source, e.target],
        detail: `client ${e.source} talks to database ${e.target} directly`,
      })),

  // ── Data ─────────────────────────────────────────────────────────────────────────────────────
  eventual_payment_data: (ctx) => {
    if (!hasTrait(ctx, 'payments') && !hasTrait(ctx, 'strong_consistency')) return [];
    return ctx.g
      .list()
      .filter(
        (n) =>
          isKeyValue(n) &&
          n.config['readConsistency'] !== 'strong' &&
          !(
            typeof n.config['transactionalShare'] === 'number' && n.config['transactionalShare'] > 0
          ) &&
          ctx.g.in(n.id).some((e) => e.deliversWrites) &&
          ctx.g.in(n.id).some((e) => e.carriesReads),
      )
      .map((n) => ({
        nodeIds: [n.id],
        detail: `${n.id} holds transactional data with eventual reads and no transactions`,
      }));
  },

  no_durable_write_target: ({ g }) =>
    entriesWithoutDurableWrites(g).map((entry) => ({
      nodeIds: [entry.id],
      detail: `writes from ${entry.id} reach no system of record or durable buffer`,
    })),

  // ── Tenancy ──────────────────────────────────────────────────────────────────────────────────
  no_tenant_rate_limit: (ctx) => {
    if (!hasTrait(ctx, 'multi_tenant') && !ctx.doc.workload.tenants) return [];
    const outcome = tenantRateLimits({ ...ctx, result: ctx.result });
    return outcome.status === 'fail'
      ? [
          {
            nodeIds: outcome.evidence.nodeIds,
            detail: outcome.reason ?? 'no per-tenant rate limit',
          },
        ]
      : [];
  },

  pooled_store_no_tenant_key: ({ g }) =>
    g
      .list()
      .filter(
        (n) =>
          (isStore(n) || isDistributedCache(n)) &&
          (n.config['isolation'] === 'pool' || n.config['isolation'] === 'bridge') &&
          !(typeof n.config['tenantKey'] === 'string' && n.config['tenantKey'] !== ''),
      )
      .map((n) => ({ nodeIds: [n.id], detail: `${n.id} pools tenants without a tenant key` })),

  // ── Operations ───────────────────────────────────────────────────────────────────────────────
  no_observability: () => [],
};

export const RULE_IDS: readonly string[] = Object.keys(RULES).sort();
