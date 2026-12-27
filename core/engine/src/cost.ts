import {
  basisDivisor,
  createPricingProvider,
  HOURS_PER_MONTH,
  quantityRatio,
  toSafeMicroUsd,
} from '@systemcraft/catalog';
import type {
  Bundles,
  CostLine,
  CostResult,
  MeterDef,
  PriceEntry,
  PriceRef,
  Regime,
} from '@systemcraft/domain';
import { isOutside } from '@systemcraft/domain';
import type { Derivations } from './derive.js';
import { autoscaledReplicas, dynamoUnits, functionShape, poolShape } from './capacity.js';
import {
  isDeadLetter,
  type Model,
  nameOf,
  type Propagation,
  type RNode,
  zeroFlow,
} from './model.js';
import { fmt } from './numeric.js';

// Cost (module 03 ENG-11, A§8.9): per node and meter, a quantity in the price's base unit (hours, GB, GB-month
// or counts); usage is aggregated per price ID, billed once through the PricingProvider (tiers walk at the
// account level), then allocated back to nodes by exact usage share. Every amount is integer micro-USD.

const GIB_KB = 1048576;

interface Usage {
  node: RNode;
  meter: MeterDef;
  priceId: string;
  quantity: number;
  item: string;
}

const num = (node: RNode, key: string, fallback: number): number => {
  const value = node.config[key];
  return typeof value === 'number' ? value : fallback;
};

/** One billing period: a propagation and the seconds of the month it covers (A§8.9). */
export interface CostPeriod {
  regime: Regime | 'batch';
  prop: Propagation;
  seconds: number;
  /** Extra seconds an autoscaled pool keeps its peak replicas (scale-in delay, A§8.7). */
  padSec?: number;
}

const APIGW_CACHE_SIZES: readonly [number, string][] = [
  [0.5, 'aws.apigw.rest.cache.0_5'],
  [1.6, 'aws.apigw.rest.cache.1_6'],
  [6.1, 'aws.apigw.rest.cache.6_1'],
  [13.5, 'aws.apigw.rest.cache.13_5'],
  [28.4, 'aws.apigw.rest.cache.28_4'],
  [58.2, 'aws.apigw.rest.cache.58_2'],
  [118, 'aws.apigw.rest.cache.118'],
  [237, 'aws.apigw.rest.cache.237'],
];

const isArm = (node: RNode): boolean => node.config['arch'] === 'arm64';

const str = (node: RNode, key: string, fallback: string): string => {
  const value = node.config[key];
  return typeof value === 'string' ? value : fallback;
};

/**
 * Prices chosen by a configuration option (D-47): the ElastiCache engine, Aurora Standard or I/O-Optimized,
 * MSK Express storage and the DynamoDB table class. Undefined when no option applies.
 */
function configuredPrice(node: RNode, meter: MeterDef): string | undefined {
  const tierPrices = node.tier?.priceIds ?? [];
  const onTier = meter.priceIds.filter((id) => tierPrices.includes(id));
  switch (node.variant.id) {
    case 'cache.redis':
      if (meter.meterId !== 'nodes') return undefined;
      return onTier.find(
        (id) =>
          (str(node, 'engine', 'valkey') === 'redisOss') ===
          id.startsWith('aws.elasticache.redis.'),
      );
    case 'rdbms.aurora':
    case 'rdbms.auroraMysql': {
      const standard = str(node, 'storageConfiguration', 'ioOptimized') === 'standard';
      if (meter.meterId === 'storage')
        return meter.priceIds.find((id) => id.includes('.standard.') === standard);
      if (meter.meterId !== 'instance' && meter.meterId !== 'replicas') return undefined;
      return onTier.find((id) => id.includes('.standard.') === standard);
    }
    case 'stream.msk':
      if (meter.meterId !== 'storage') return undefined;
      return meter.priceIds.find(
        (id) => id.includes('.express.') === (node.tier?.id.startsWith('express.') ?? false),
      );
    case 'nosql.dynamodb': {
      if (node.config['tableClass'] !== 'standardIA') return undefined;
      if (meter.meterId !== 'reads' && meter.meterId !== 'writes') return undefined;
      const provisioned = node.config['capacityMode'] === 'provisioned';
      const reads = meter.meterId === 'reads';
      if (provisioned) return reads ? 'aws.dynamodb.ia.rcuHour' : 'aws.dynamodb.ia.wcuHour';
      return reads ? 'aws.dynamodb.ia.reads' : 'aws.dynamodb.ia.writes';
    }
    default:
      return undefined;
  }
}

/** The organiser's function price covers 512 MB, ≤ 100 ms x86 invocations; anything else uses AWS GB-s rates. */
const chartFunction = (node: RNode): boolean =>
  num(node, 'memoryMB', 512) === 512 && num(node, 'durationMs', 100) <= 100 && !isArm(node);

function pickPrice(node: RNode, meter: MeterDef): string | undefined {
  const pick = (want: string | undefined) =>
    want !== undefined && meter.priceIds.includes(want) ? want : undefined;
  switch (meter.quantityFormulaId) {
    case 'cost.apigwCache': {
      const gb = num(node, 'cacheGB', 0);
      const size =
        APIGW_CACHE_SIZES.find(([s]) => s >= gb) ?? APIGW_CACHE_SIZES[APIGW_CACHE_SIZES.length - 1];
      return pick(size?.[1]);
    }
    case 'cost.lambdaRequests':
      return pick(chartFunction(node) ? 'chart.function' : 'aws.lambda.requests');
    case 'cost.lambdaDuration':
      return pick(isArm(node) ? 'aws.lambda.duration.arm' : 'aws.lambda.duration.x86');
    case 'cost.lambdaProvisioned':
      return pick(isArm(node) ? 'aws.lambda.provisioned.arm' : 'aws.lambda.provisioned.x86');
    case 'cost.dynamoReads':
      return (
        pick(configuredPrice(node, meter)) ??
        pick(
          node.config['capacityMode'] === 'provisioned'
            ? 'aws.dynamodb.rcuHour'
            : 'chart.nosql.read',
        )
      );
    case 'cost.dynamoWrites':
      return (
        pick(configuredPrice(node, meter)) ??
        pick(
          node.config['capacityMode'] === 'provisioned'
            ? 'aws.dynamodb.wcuHour'
            : 'chart.nosql.write',
        )
      );
    case 'cost.sqsRequests':
      if (node.config['queueType'] === 'fifo') return pick('aws.sqs.fifo.requests');
      if (meter.priceIds.length > 1)
        return pick(isDeadLetter(node) ? 'chart.dlq' : 'chart.queue') ?? meter.priceIds[0];
      break;
    case 'cost.requests':
      if (node.variant.id === 'cdn.cloudfront')
        return pick(
          str(node, 'protocol', 'https') === 'http'
            ? 'aws.cloudfront.httpRequests'
            : 'aws.cloudfront.httpsRequests',
        );
      if (node.variant.id === 'waf.webAcl') {
        const wcu = num(node, 'wcu', 1500);
        if (wcu <= 1500) return pick('chart.waf.request');
        return pick(`aws.waf.requests.wcu${Math.min(5000, Math.ceil(wcu / 500) * 500)}`);
      }
      break;
    case 'cost.dnsQueries': {
      if (node.config['aliasRecords'] === true) return pick('aws.route53.queries.alias');
      const policy = str(node, 'routingPolicy', 'simple');
      return pick(
        policy === 'latency'
          ? 'aws.route53.queries.latency'
          : policy === 'geolocation'
            ? 'aws.route53.queries.geo'
            : 'chart.dns.query',
      );
    }
    case 'cost.fixedMonth':
      if (meter.meterId === 'cluster')
        return pick(
          node.config['kubernetesSupport'] === 'extended'
            ? 'aws.eks.extendedSupport'
            : 'chart.k8s.cluster',
        );
      break;
    case 'cost.cacheDurability':
      // No SKU for the node type means the add-on has no price: missing, never another tier's rate.
      return meter.priceIds.find((id) => (node.tier?.priceIds ?? []).includes(id));
    case 'cost.shieldEgress':
      return pick(`aws.shield.advanced.dtOut.${str(node, 'shieldProtects', 'elb')}`);
    case 'cost.kinesisIngress':
    case 'cost.kinesisEgress':
      return pick(
        meter.priceIds.find(
          (id) =>
            id.includes('Advantage') ===
            (str(node, 'capacityMode', 'provisioned') === 'onDemandAdvantage'),
        ),
      );
    default:
      break;
  }
  const variantPick = configuredPrice(node, meter);
  if (variantPick !== undefined) return variantPick;
  if (meter.priceIds.length === 1) return meter.priceIds[0];
  const tierPrices = node.tier?.priceIds ?? [];
  return meter.priceIds.find((id) => tierPrices.includes(id)) ?? meter.priceIds[0];
}

const inflowOf = (p: Propagation, id: string): number => {
  const f = p.nodeIn.get(id);
  return (f?.read ?? 0) + (f?.write ?? 0);
};

/** Mean payload per message arriving at a node, KB; the workload payload when nothing arrives. */
const kbOf = (p: Propagation, id: string, fallback: number): number => {
  const f = p.nodeIn.get(id);
  const n = (f?.read ?? 0) + (f?.write ?? 0);
  return n > 0 && f && f.bytes > 0 ? f.bytes / n / 1024 : fallback;
};

/**
 * The part of the reads into a node that no CDN answers. Route 53 and a firewall are only on the way to what does, so a
 * CDN behind them still sends the answers (A§8.9, errata 2026-12-27).
 */
function pastCdn(model: Model, prop: Propagation, id: string): number {
  const archetype = model.nodes.get(id)?.archetype;
  if (archetype === 'cache.edge') return 0;
  if (archetype !== 'router.dns' && archetype !== 'filter') return 1;
  const onward = (model.out.get(id) ?? []).map((e) => ({
    reads: prop.edges.get(e.id)?.source.read ?? 0,
    target: e.target,
  }));
  const total = onward.reduce((sum, { reads }) => sum + reads, 0);
  if (!(total > 0)) return 1;
  return onward.reduce((sum, e) => sum + e.reads * pastCdn(model, prop, e.target), 0) / total;
}

/** KB a second that a node sends back to its callers: each connection's reads at its own size (A§8.9). */
const servedKB = (model: Model, p: Propagation, id: string): number =>
  (model.in.get(id) ?? []).reduce(
    (sum, e) => sum + (p.edges.get(e.id)?.read ?? 0) * e.payloadKB,
    0,
  );

/** Inbound requests weighted by ⌈edge payload ÷ chunk⌉ (API Gateway 512 KB, SNS 64 KB, WebSocket 32 KB). */
const chunkedInbound = (model: Model, p: Propagation, id: string, chunkKB: number): number =>
  (model.in.get(id) ?? []).reduce((sum, e) => {
    const f = p.edges.get(e.id);
    return sum + ((f?.read ?? 0) + (f?.write ?? 0)) * Math.max(1, Math.ceil(e.payloadKB / chunkKB));
  }, 0);

function meterUsage(
  model: Model,
  node: RNode,
  meter: MeterDef,
  periods: readonly CostPeriod[],
  payloadKB: number,
): { quantity: number; item: string } {
  const integrate = (rate: (p: Propagation) => number): number => {
    let total = 0;
    for (const period of periods) total += rate(period.prop) * period.seconds;
    return total;
  };
  const billing = node.deployment?.billingFactor;
  const id = node.id;
  switch (meter.quantityFormulaId) {
    case 'cost.requestsTiered':
      return { item: 'Requests', quantity: integrate((p) => chunkedInbound(model, p, id, 512)) };
    case 'cost.requests':
      return {
        item: node.archetype === 'sink.quota' ? 'Emails' : 'Requests',
        quantity: integrate((p) => inflowOf(p, id)),
      };
    case 'cost.publishes':
      return {
        item: 'Published events (64 KB chunks)',
        quantity: integrate((p) => chunkedInbound(model, p, id, 64)),
      };
    case 'cost.messages':
      return {
        item: 'Messages (32 KB chunks)',
        quantity: integrate((p) => chunkedInbound(model, p, id, 32)),
      };
    case 'cost.connectionMinutes':
      return {
        item: `Connection minutes (${fmt(num(node, 'connections', 0))} connections)`,
        quantity: num(node, 'connections', 0) * HOURS_PER_MONTH * 60,
      };
    case 'cost.fixedMonth': {
      const priceId = pickPrice(node, meter) ?? '';
      const count =
        priceId === 'chart.waf.rule'
          ? num(node, 'ruleCount', 0)
          : priceId === 'chart.stream'
            ? num(node, 'shards', 1)
            : 1;
      const label =
        priceId === 'chart.waf.rule'
          ? `Rules × ${count}`
          : priceId === 'chart.stream'
            ? `Shards × ${count}`
            : meter.meterId === 'zone'
              ? 'Hosted zone'
              : meter.meterId === 'acl'
                ? 'Web ACL'
                : 'Fixed monthly fee';
      return { item: label, quantity: HOURS_PER_MONTH * count };
    }
    case 'cost.invocations':
      return { item: 'Scheduled runs', quantity: integrate((p) => p.seeds.get(id)?.write ?? 0) };
    case 'cost.workflowSteps':
      return {
        item: `State transitions (${fmt(num(node, 'stepsPerExecution', 1))} per execution)`,
        quantity: integrate((p) => inflowOf(p, id)) * num(node, 'stepsPerExecution', 1),
      };
    case 'cost.mau':
      return { item: 'Monthly active users', quantity: num(node, 'monthlyActiveUsers', 0) };
    case 'cost.dnsQueries': {
      const configured = node.config['queriesPerMonth'];
      return {
        item: 'DNS queries',
        quantity:
          typeof configured === 'number'
            ? configured
            : integrate((p) => inflowOf(p, id)) * model.assumption('dns.queriesPerRequest', 0.01),
      };
    }
    case 'cost.nlcuHours': {
      const perConn = model.assumption('nlb.requestsPerConnection', 20);
      const duration = model.assumption('nlb.connectionDurationSec', 10);
      const lcu = (dim: string, fallback: number) =>
        node.capacity.find((c) => c.dimension === dim)?.value ?? fallback;
      const newPerLcu = lcu('nlcuNewConnections', 800);
      const activePerLcu = lcu('nlcuActiveConnections', 100000);
      const gbPerLcu = lcu('nlcuProcessedGB', 1);
      return {
        item: 'NLCU-hours',
        quantity: integrate((p) => {
          const fresh = inflowOf(p, id) / perConn;
          const gbPerHour = ((p.nodeIn.get(id)?.bytes ?? 0) * 3600) / 1e9;
          return (
            Math.max(fresh / newPerLcu, (fresh * duration) / activePerLcu, gbPerHour / gbPerLcu) /
            3600
          );
        }),
      };
    }
    case 'cost.apigwCache': {
      const gb = num(node, 'cacheGB', 0);
      return { item: `Response cache ${fmt(gb)} GB`, quantity: gb > 0 ? HOURS_PER_MONTH : 0 };
    }
    case 'cost.cdnEgress':
      return {
        item: 'Data transfer out',
        quantity: integrate((p) => servedKB(model, p, id)) / GIB_KB,
      };
    case 'cost.lambdaRequests': {
      const f = functionShape(model, node);
      return { item: 'Invocations', quantity: integrate((p) => inflowOf(p, id) / f.batch) };
    }
    case 'cost.lambdaDuration': {
      if (chartFunction(node)) return { item: 'Duration (in the chart price)', quantity: 0 };
      const f = functionShape(model, node);
      return {
        item: `Duration ${fmt(f.memoryMB)} MB × ${fmt(f.durationMs)} ms`,
        quantity:
          integrate((p) => inflowOf(p, id) / f.batch) * (f.durationMs / 1000) * (f.memoryMB / 1024),
      };
    }
    case 'cost.lambdaProvisioned': {
      const f = functionShape(model, node);
      return {
        item: `Provisioned concurrency × ${fmt(f.provisioned)}`,
        quantity: f.provisioned * (f.memoryMB / 1024) * HOURS_PER_MONTH * 3600,
      };
    }
    case 'cost.sqsRequests': {
      const batch = Math.max(1, num(node, 'batchSize', 1));
      return {
        item: 'Send, receive and delete actions',
        quantity: integrate((p) => {
          const m = inflowOf(p, id);
          const kb = kbOf(p, id, payloadKB);
          const send = m * Math.max(1, Math.ceil(kb / 64));
          const consumed =
            isDeadLetter(node) || (model.out.get(id) ?? []).length === 0
              ? 0
              : 2 * (m / batch) * Math.max(1, Math.ceil((batch * kb) / 64));
          return send + consumed;
        }),
      };
    }
    case 'cost.kinesisPut':
      return {
        item: 'PUT payload units (25 KB)',
        quantity: integrate(
          (p) => inflowOf(p, id) * Math.max(1, Math.ceil(kbOf(p, id, payloadKB) / 25)),
        ),
      };
    case 'cost.firehoseIngest':
      return {
        item: 'Data ingested (5 KB increments)',
        quantity:
          integrate(
            (p) => inflowOf(p, id) * Math.max(1, Math.ceil(kbOf(p, id, payloadKB) / 5)) * 5,
          ) / GIB_KB,
      };
    case 'cost.brokerStorage':
      return {
        item: `Broker storage ${fmt(num(node, 'storageGB', 0))} GB × ${fmt(num(node, 'brokers', 1))}`,
        quantity: num(node, 'storageGB', 0) * num(node, 'brokers', 1),
      };
    case 'cost.dynamoReads':
    case 'cost.dynamoWrites': {
      const reads = meter.quantityFormulaId === 'cost.dynamoReads';
      const provisioned = node.config['capacityMode'] === 'provisioned';
      const target = model.assumption('dynamodb.provisionedTarget', 0.7);
      const units = (p: Propagation) => {
        const f = p.nodeIn.get(id) ?? zeroFlow();
        const d = dynamoUnits(node, f, payloadKB);
        return reads ? d.rru : d.wru;
      };
      return provisioned
        ? {
            item: reads ? 'Provisioned RCU-hours' : 'Provisioned WCU-hours',
            quantity: integrate((p) => units(p) / target / 3600),
          }
        : {
            item: reads ? 'Read request units' : 'Write request units',
            quantity: integrate(units),
          };
    }
    case 'cost.s3Puts':
      return { item: 'PUT requests', quantity: integrate((p) => p.nodeIn.get(id)?.write ?? 0) };
    case 'cost.s3Gets':
      return { item: 'GET requests', quantity: integrate((p) => p.nodeIn.get(id)?.read ?? 0) };
    case 'cost.serverlessData':
      return {
        item: `Data stored ${fmt(num(node, 'dataGB', 0))} GB`,
        quantity: num(node, 'dataGB', 0) * HOURS_PER_MONTH,
      };
    case 'cost.ecpu':
      return {
        item: 'ElastiCache Processing Units',
        quantity: integrate((p) => {
          const ops = p.cacheOps.get(id);
          const count = ops ? ops.lookups + ops.writeOps : inflowOf(p, id);
          return count * Math.max(1, Math.ceil(kbOf(p, id, payloadKB)));
        }),
      };
    case 'cost.resourceHours': {
      const units = num(node, 'dpus', num(node, 'rpus', 1));
      const perUnit = node.capacity.find((c) => c.dimension === 'records')?.value ?? 0;
      const batch = model.batch;
      const unitLabel = node.config['dpus'] !== undefined ? 'DPU' : 'RPU';
      if (!batch) {
        return {
          item: `${unitLabel}s × ${fmt(units)}, always on`,
          quantity: units * HOURS_PER_MONTH,
        };
      }
      const runHours = perUnit > 0 ? batch.records / (units * perUnit) / 3600 : 0;
      const hours = Math.max(num(node, 'hoursPerRun', 0), runHours);
      return {
        item: `${unitLabel}s × ${fmt(units)} × ${fmt(hours)} h × ${fmt(batch.runsPerMonth)} runs`,
        quantity: units * hours * batch.runsPerMonth,
      };
    }
    case 'cost.tierInstance': {
      const factor = billing?.instance ?? 1;
      const deployment = node.deployment ? `, ${node.deployment.deployment}` : '';
      if (node.archetype === 'pool.instances' && node.spec.policies?.autoscaling) {
        const p = poolShape(node);
        const replicas = (prop: Propagation) => {
          const f = prop.nodeIn.get(id);
          return (
            autoscaledReplicas(node, (f?.read ?? 0) + (f?.write ?? 0), p.perInstance, false) ??
            p.replicas
          );
        };
        const requestPeriods = periods.filter((x) => x.regime !== 'batch');
        const floor = requestPeriods.reduce(
          (m, x) => Math.min(m, replicas(x.prop)),
          Number.POSITIVE_INFINITY,
        );
        let hours = 0;
        for (const x of requestPeriods) {
          const r = replicas(x.prop);
          hours += (r * x.seconds + (r - floor) * (x.padSec ?? 0)) / 3600;
        }
        return {
          item: `${node.tier?.id ?? 'Instance'}, autoscaled ${node.spec.policies.autoscaling.min}–${node.spec.policies.autoscaling.max}${deployment}`,
          quantity: hours * factor,
        };
      }
      const count =
        node.archetype === 'pool.instances'
          ? num(node, 'replicas', 1)
          : node.archetype === 'buffer.stream'
            ? num(node, 'brokers', 1)
            : node.archetype === 'pool.partitioned'
              ? num(node, 'instances', 1)
              : 1;
      return {
        item: `${node.tier?.id ?? 'Instance'} × ${count}${deployment}`,
        quantity: HOURS_PER_MONTH * count * factor,
      };
    }
    case 'cost.ipv4Hours':
      return {
        item: 'Public IPv4 addresses',
        quantity:
          node.config['scheme'] === 'internal'
            ? 0
            : num(node, 'publicIPv4Count', 0) * HOURS_PER_MONTH,
      };
    case 'cost.storage':
      return { item: 'Storage', quantity: num(node, 'storageGB', 0) * (billing?.storage ?? 1) };
    case 'cost.replicas':
      return { item: 'Read replicas', quantity: num(node, 'readReplicas', 0) * HOURS_PER_MONTH };
    // Each replica keeps a full copy in one zone, whatever the primary's deployment (A§8.9). Aurora has no such meter.
    case 'cost.replicaStorage':
      return {
        item: 'Read replica storage',
        quantity: num(node, 'readReplicas', 0) * num(node, 'storageGB', 0),
      };
    case 'cost.cacheNodes': {
      const nodes = num(node, 'shards', 1) * (1 + num(node, 'replicasPerShard', 0));
      return {
        item: `${node.tier?.id ?? 'Cache'} nodes × ${nodes}`,
        quantity: nodes * HOURS_PER_MONTH,
      };
    }
    case 'cost.egress': {
      const share = model.assumption('egress.share', 1);
      // Reads answered through a CDN are billed as CDN data transfer, not as origin egress. Every other answer has the
      // size of its connection, and the client pays for it once, however often it had to be asked for.
      const outs = model.out.get(id) ?? [];
      const answersKB = (p: Propagation) =>
        outs.reduce(
          (sum, e) =>
            sum + (p.edges.get(e.id)?.source.read ?? 0) * e.payloadKB * pastCdn(model, p, e.target),
          0,
        );
      return {
        item: 'Internet egress',
        quantity: (integrate(answersKB) * share) / GIB_KB,
      };
    }
    case 'cost.countMonth':
      return {
        item: `${meter.meterId} × ${fmt(num(node, meter.meterId, 0))}`,
        quantity: num(node, meter.meterId, 0) * HOURS_PER_MONTH,
      };
    case 'cost.configGBMonth':
      return { item: `${meter.meterId} GB-month`, quantity: num(node, meter.meterId, 0) };
    case 'cost.flagMonth':
      return {
        item: meter.meterId,
        quantity: node.config[meter.meterId] === true ? HOURS_PER_MONTH : 0,
      };
    case 'cost.botControlRequests':
      return {
        item: 'Requests inspected by Bot Control',
        quantity: node.config['botControl'] === true ? integrate((p) => inflowOf(p, id)) : 0,
      };
    case 'cost.shieldEgress':
      return {
        item: 'Shield Advanced data transfer out',
        quantity:
          node.config['shieldAdvanced'] === true
            ? integrate((p) => servedKB(model, p, id)) / GIB_KB
            : 0,
      };
    case 'cost.kpuHours':
      return {
        item: `KPUs × ${fmt(num(node, 'kpus', 1))} + 1 orchestration`,
        quantity: (num(node, 'kpus', 1) + 1) * HOURS_PER_MONTH,
      };
    case 'cost.flinkStorage':
      return {
        item: 'Running application storage, 50 GB per KPU',
        quantity: num(node, 'kpus', 1) * 50,
      };
    case 'cost.cacheDurability': {
      const nodes = num(node, 'shards', 1) * (1 + num(node, 'replicasPerShard', 0));
      return {
        item: `Synchronous durability × ${fmt(nodes)} nodes`,
        quantity: node.config['durability'] === 'sync' ? nodes * HOURS_PER_MONTH : 0,
      };
    }
    case 'cost.ioRequests': {
      const standard = str(node, 'storageConfiguration', 'standard') === 'standard';
      return {
        item: 'Storage I/O requests',
        quantity: standard
          ? integrate((p) => inflowOf(p, id)) * model.assumption('aurora.ioPerOperation', 1)
          : 0,
      };
    }
    case 'cost.kinesisShards': {
      const provisioned = str(node, 'capacityMode', 'provisioned') === 'provisioned';
      return {
        item: `Shards × ${fmt(num(node, 'shards', 1))}`,
        quantity: provisioned ? num(node, 'shards', 1) * HOURS_PER_MONTH : 0,
      };
    }
    case 'cost.kinesisStreamHours':
      return {
        item: 'On-demand stream',
        quantity: str(node, 'capacityMode', 'provisioned') === 'onDemand' ? HOURS_PER_MONTH : 0,
      };
    case 'cost.kinesisIngress':
    case 'cost.kinesisEgress': {
      const onDemand = str(node, 'capacityMode', 'provisioned') !== 'provisioned';
      const consumers =
        meter.quantityFormulaId === 'cost.kinesisEgress'
          ? Math.max(1, (model.out.get(id) ?? []).length)
          : 1;
      return {
        item: meter.quantityFormulaId === 'cost.kinesisIngress' ? 'Data written' : 'Data read',
        quantity: onDemand
          ? (integrate((p) => p.nodeIn.get(id)?.bytes ?? 0) * consumers) / (GIB_KB * 1024)
          : 0,
      };
    }
    case 'cost.efoHours': {
      const provisioned = str(node, 'capacityMode', 'provisioned') === 'provisioned';
      const n = num(node, 'efoConsumers', 0) * num(node, 'shards', 1);
      return {
        item: 'Enhanced fan-out consumer-shards',
        quantity: provisioned ? n * HOURS_PER_MONTH : 0,
      };
    }
    case 'cost.efoData':
      return {
        item: 'Data read by enhanced fan-out',
        quantity:
          str(node, 'capacityMode', 'provisioned') === 'provisioned'
            ? (integrate((p) => p.nodeIn.get(id)?.bytes ?? 0) * num(node, 'efoConsumers', 0)) /
              (GIB_KB * 1024)
            : 0,
      };
    case 'cost.mskDataIn':
      // Express brokers only: Standard brokers carry no per-GB charge.
      return {
        item: 'Data written',
        quantity: node.tier?.id.startsWith('express.')
          ? integrate((p) => p.nodeIn.get(id)?.bytes ?? 0) / (GIB_KB * 1024)
          : 0,
      };
    case 'cost.snsDeliveries': {
      if (meter.meterId === 'deliveriesEmail')
        return {
          item: 'Email deliveries',
          quantity: integrate((p) => inflowOf(p, id)) * num(node, 'emailSubscribers', 0),
        };
      const kind = (targetId: string): string => {
        const t = model.nodes.get(targetId);
        if (!t) return 'deliveriesHttp';
        if (t.archetype === 'buffer.queue' || t.archetype === 'pool.concurrency')
          return 'deliveriesSqsLambda';
        // D-47 has no Firehose component, so the Firehose delivery meter stays at zero.
        return 'deliveriesHttp';
      };
      return {
        item: 'Deliveries',
        quantity: integrate((p) =>
          (model.out.get(id) ?? []).reduce((sum, e) => {
            const f = p.edges.get(e.id);
            return kind(e.target) === meter.meterId ? sum + (f?.read ?? 0) + (f?.write ?? 0) : sum;
          }, 0),
        ),
      };
    }
    default:
      throw new Error(`Meter formula ${meter.quantityFormulaId} has no implementation`);
  }
}

function priceRefs(
  entry: PriceEntry,
  units: number,
  region: string,
  retrievedAt: string,
): [PriceRef, ...PriceRef[]] {
  const tiers = [...entry.tiers].sort((a, b) => a.from - b.from);
  const refs = tiers
    .filter((tier, index) => index === 0 || units > tier.from)
    .map((tier, index): PriceRef => {
      const base = {
        priceId: entry.priceId,
        unitPriceUsd: tier.unitPriceUsd,
        unit: entry.unit,
        region,
        pricingModel: entry.pricingModel,
        sourceUrl: entry.sourceUrl,
        retrievedAt,
      };
      return entry.origin === 'organiser_chart'
        ? {
            ...base,
            origin: 'organiser_chart',
            chartId:
              entry.chartIds[Math.min(index, entry.chartIds.length - 1)] ?? entry.chartIds[0],
          }
        : { ...base, origin: 'aws_reference', sku: entry.sku };
    });
  return refs as [PriceRef, ...PriceRef[]];
}

function tierWalkText(entry: PriceEntry, units: number): string {
  const tiers = [...entry.tiers].sort((a, b) => a.from - b.from);
  const parts: string[] = [];
  tiers.forEach((tier, index) => {
    const next = tiers[index + 1];
    const span = Math.min(units, next ? next.from : units) - tier.from;
    if (span > 0 || index === 0) parts.push(`${fmt(Math.max(span, 0))} × $${tier.unitPriceUsd}`);
  });
  return parts.join(' + ');
}

const usd = (micro: bigint): string => {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / 1000000n;
  const cents = (abs % 1000000n).toString().padStart(6, '0');
  return `${negative ? '−' : ''}$${whole.toString()}.${cents}`;
};

const INTER_REGION: Record<string, string> = {
  'us-east-2': 'aws.dataTransfer.interRegion.use2',
  'us-west-2': 'aws.dataTransfer.interRegion.usw2',
  'eu-west-1': 'aws.dataTransfer.interRegion.euw1',
};

/**
 * Data transfer between boundary frames (D-47): an edge whose ends sit in different AZ frames bills inter-AZ
 * transfer once out and once in ($0.01 + $0.01 per GB); an edge into a Region frame outside us-east-1 bills
 * inter-Region transfer out of us-east-1. Attributed to the edge's source node.
 */
function transferUsages(model: Model, periods: readonly CostPeriod[]): Usage[] {
  const frameOf = (kind: string, nodeId: string) =>
    model.groups.find((g) => g.kind === kind && g.nodeIds.includes(nodeId));
  const usages: Usage[] = [];
  for (const e of model.edges) {
    const source = model.nodes.get(e.source);
    if (!source) continue;
    let gb = 0;
    for (const period of periods)
      gb += ((period.prop.edges.get(e.id)?.bytes ?? 0) * period.seconds) / (GIB_KB * 1024);
    if (!(gb > 0)) continue;
    const fromAz = frameOf('az', e.source);
    const toAz = frameOf('az', e.target);
    if (fromAz && toAz && fromAz.id !== toAz.id) {
      usages.push({
        node: source,
        meter: {
          meterId: 'interAzTransfer',
          priceIds: ['aws.dataTransfer.interAz'],
          quantityFormulaId: 'cost.interAz',
        },
        priceId: 'aws.dataTransfer.interAz',
        quantity: gb * 2,
        item: `Inter-AZ transfer ${e.source} → ${e.target}, billed out and in`,
      });
    }
    const fromRegion = frameOf('region', e.source)?.regionCode ?? 'us-east-1';
    const toRegion = frameOf('region', e.target)?.regionCode ?? 'us-east-1';
    const regionPrice = fromRegion === 'us-east-1' ? INTER_REGION[toRegion] : undefined;
    if (regionPrice) {
      usages.push({
        node: source,
        meter: {
          meterId: 'interRegionTransfer',
          priceIds: [regionPrice],
          quantityFormulaId: 'cost.interRegion',
        },
        priceId: regionPrice,
        quantity: gb,
        item: `Inter-Region transfer ${e.source} → ${e.target} (us-east-1 to ${toRegion})`,
      });
    }
  }
  return usages;
}

/** NAT gateways of a design that calls outside: one in each of two Availability Zones (assumed, A§8.9). */
const NAT_GATEWAYS = 2;

/** Instances run in private subnets; a function joins the VPC only to reach what lives there. */
function inVpc(model: Model, node: RNode): boolean {
  if (node.archetype === 'pool.instances') return true;
  return (model.out.get(node.id) ?? []).some((e) => {
    const target = model.nodes.get(e.target);
    return (
      target !== undefined &&
      !isOutside(target.spec) &&
      (target.archetype === 'pool.instances' ||
        target.archetype === 'store.primaryReplica' ||
        target.archetype === 'cache.distributed')
    );
  });
}

/**
 * Data sent to systems someone else runs (A§8.9, errata 2026-12-26): every call sends its connection's payload over
 * the internet and, from inside the VPC, through a NAT gateway. What comes back is free to receive; its NAT
 * processing is not counted, because no input gives its size. Attributed to the caller, who pays for it.
 */
function outsideUsages(model: Model, periods: readonly CostPeriod[]): Usage[] {
  const usages: Usage[] = [];
  const behindNat = new Map<string, RNode>();
  const add = (node: RNode, meterId: string, priceId: string, quantity: number, item: string) =>
    usages.push({
      node,
      meter: { meterId, priceIds: [priceId], quantityFormulaId: 'cost.outsideTransfer' },
      priceId,
      quantity,
      item,
    });
  for (const e of model.edges) {
    const source = model.nodes.get(e.source);
    const target = model.nodes.get(e.target);
    if (!source || !target || !isOutside(target.spec) || isOutside(source.spec)) continue;
    let gb = 0;
    for (const period of periods)
      gb += ((period.prop.edges.get(e.id)?.bytes ?? 0) * period.seconds) / (GIB_KB * 1024);
    if (!(gb > 0)) continue;
    const way = `${e.source} → ${e.target}`;
    add(source, 'outsideTransfer', 'aws.dataTransfer.internetOut', gb, `Data sent out ${way}`);
    if (!inVpc(model, source)) continue;
    add(source, 'natData', 'chart.nat.data', gb, `NAT gateway data ${way}`);
    behindNat.set(source.id, source);
  }
  const shared = behindNat.size > 1 ? `, shared by ${behindNat.size} callers` : '';
  for (const node of behindNat.values()) {
    const hours = (NAT_GATEWAYS * HOURS_PER_MONTH) / behindNat.size;
    add(node, 'natGateway', 'chart.nat.base', hours, `NAT gateways × ${NAT_GATEWAYS}${shared}`);
  }
  return usages;
}

export interface CostOutcome {
  cost: CostResult;
  totalMicro?: bigint;
}

export function computeCost(
  model: Model,
  bundles: Bundles,
  periods: readonly CostPeriod[],
  payloadKB: number,
  region: string,
  derivations: Derivations,
): CostOutcome {
  const provider = createPricingProvider(bundles.pricing);
  const usages: Usage[] = [];
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    // Whoever runs an outside system pays for it; only the data sent there is ours.
    if (!node || isOutside(node.spec)) continue;
    for (const meter of node.variant.meters) {
      const priceId = pickPrice(node, meter);
      const { quantity, item } = meterUsage(model, node, meter, periods, payloadKB);
      if (!(quantity > 0)) continue;
      if (priceId === undefined || 'code' in provider.price(priceId)) {
        const missing = priceId ?? meter.meterId;
        return {
          cost: {
            status: 'UNAVAILABLE',
            reason: {
              code: 'E_PRICE_MISSING',
              item: missing,
              nodeId: id,
              message: `No price for ${missing} (${nameOf(node)}); the cost is unavailable, never $0`,
            },
          },
        };
      }
      usages.push({ node, meter, priceId, quantity, item });
    }
  }

  const transfer = [...transferUsages(model, periods), ...outsideUsages(model, periods)];
  for (const usage of transfer) {
    if ('code' in provider.price(usage.priceId)) {
      return {
        cost: {
          status: 'UNAVAILABLE',
          reason: {
            code: 'E_PRICE_MISSING',
            item: usage.priceId,
            nodeId: usage.node.id,
            message: `No price for ${usage.priceId}; the cost is unavailable, never $0`,
          },
        },
      };
    }
    usages.push(usage);
  }

  const allocated = new Map<Usage, bigint>();
  const accountUnits = new Map<string, number>();
  const byPrice = new Map<string, Usage[]>();
  for (const usage of usages)
    byPrice.set(usage.priceId, [...(byPrice.get(usage.priceId) ?? []), usage]);
  for (const [priceId, group] of byPrice) {
    const total = group.reduce((sum, u) => sum + u.quantity, 0);
    const billed = provider.bill(priceId, total);
    if (!billed.ok) {
      return {
        cost: {
          status: 'UNAVAILABLE',
          reason: {
            code: 'E_PRICE_MISSING',
            item: priceId,
            nodeId: group[0]?.node.id,
            message: `Price ${priceId} could not be applied (${billed.issue.code})`,
          },
        },
      };
    }
    accountUnits.set(priceId, billed.units);
    // Exact shares: amount_i = ⌊total × q_i ÷ Q⌋, residual micro-USD to nodes in ID order.
    const ratios = group.map((u) => quantityRatio(u.quantity));
    const denominator = ratios.reduce((d, r) => d * r.d, 1n);
    const scaled = ratios.map((r) => (r.n * denominator) / r.d);
    const sum = scaled.reduce((a, b) => a + b, 0n);
    let given = 0n;
    group.forEach((u, i) => {
      const share = sum > 0n ? (billed.microUsd * (scaled[i] ?? 0n)) / sum : 0n;
      allocated.set(u, share);
      given += share;
    });
    let residual = billed.microUsd - given;
    for (let i = 0; residual > 0n; i = (i + 1) % group.length) {
      const u = group[i];
      if (!u) break;
      allocated.set(u, (allocated.get(u) ?? 0n) + 1n);
      residual -= 1n;
    }
  }

  const lines: CostLine[] = [];
  const byNode: Record<string, number> = {};
  let total = 0n;
  for (const usage of usages) {
    const entry = provider.price(usage.priceId) as PriceEntry;
    const micro = allocated.get(usage) ?? 0n;
    const divisor = Number(basisDivisor(entry.basis));
    const units = usage.quantity / divisor;
    const account = accountUnits.get(usage.priceId) ?? units;
    const shared = (byPrice.get(usage.priceId)?.length ?? 1) > 1;
    const walk = tierWalkText(entry, account);
    const derivation = `${fmt(units)} ${entry.unit}${shared ? ` (share of ${fmt(account)} account-wide: ${walk})` : `: ${walk}`} = ${usd(micro)}`;
    const index = lines.length;
    lines.push({
      nodeId: usage.node.id,
      item: usage.item,
      elasticity: usage.node.variant.elasticity,
      quantity: units,
      unit: entry.unit,
      microUsd: toSafeMicroUsd(micro),
      priceRefs: priceRefs(entry, account, region, bundles.pricing.retrievedAt),
      derivation,
    });
    derivations.add(
      `/cost/lines/${index}/microUsd`,
      usage.meter.quantityFormulaId === 'cost.egress' ? 'cost.egress' : 'cost.line',
      derivation,
      { quantity: units, unit: entry.unit, priceId: usage.priceId, accountQuantity: account },
      toSafeMicroUsd(micro),
    );
    byNode[usage.node.id] = (byNode[usage.node.id] ?? 0) + toSafeMicroUsd(micro);
    total += micro;
  }
  const totalMicroUsd = toSafeMicroUsd(total);
  derivations.add(
    '/cost/totalMicroUsd',
    'cost.tiers',
    `Σ ${lines.length} cost lines = ${usd(total)}`,
    { lines: lines.length },
    totalMicroUsd,
  );

  return {
    totalMicro: total,
    cost: {
      status: 'AVAILABLE',
      totalMicroUsd,
      peakProvisionedMicroUsd: totalMicroUsd,
      byNode,
      sharedMicroUsd: 0,
      lines,
      snapshot: { id: bundles.pricing.snapshotId, retrievedAt: bundles.pricing.retrievedAt },
    },
  };
}

export { usd };
