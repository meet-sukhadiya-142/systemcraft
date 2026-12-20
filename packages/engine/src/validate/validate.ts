import { resolveEdgeRule } from '@systemcraft/catalog';
import { DOC_LIMITS, type ArchitectureDoc, type Bundles, type Issue } from '@systemcraft/domain';
import { topologicalOrder } from '../graph/order.js';
import { propagate } from '../propagate/propagate.js';
import { num, resolveGraph, type ResolvedGraph } from '../resolve/resolve.js';
import { configProblems } from './config.js';

// E1-D1-04, A§8.3 validation V1–V11 (G1, G2). Errors make the result invalid; warnings and info never do. Graph-size
// and structural limits are the schema's (CONTRACTS §3.1); everything here is "invalid but storable". Implied
// cache-aside edges (R-CA) are resolved before the cycle (V4) and reachability (V5) checks.

const SECONDS_PER_MONTH = DOC_LIMITS.workload.secondsPerMonth;
const FORWARDING = ['router.', 'filter', 'limiter', 'cache.edge', 'buffer.'];
const isForwarding = (archetype: string) =>
  FORWARDING.some((prefix) => archetype.startsWith(prefix));

function issue(
  code: string,
  severity: Issue['severity'],
  ruleId: string,
  message: string,
  extra: Partial<Issue> = {},
): Issue {
  return { code, severity, ruleId, message, ...extra };
}

const isInt = (value: number) => Number.isInteger(value);

function v1Catalog(doc: ArchitectureDoc, bundles: Bundles): Issue[] {
  const issues: Issue[] = [];
  const variants = new Map(bundles.catalog.variants.map((variant) => [variant.id, variant]));
  doc.nodes.forEach((node, index) => {
    const at = `/nodes/${String(index)}`;
    const variant = variants.get(node.variant);
    if (variant === undefined) {
      issues.push(
        issue('E_UNKNOWN_VARIANT', 'error', 'V1', `Variant ${node.variant} is not in the catalog`, {
          nodeId: node.id,
          field: `${at}/variant`,
        }),
      );
      return;
    }
    if (node.type !== variant.family) {
      issues.push(
        issue(
          'E_UNKNOWN_TYPE',
          'error',
          'V1',
          `Type ${node.type} does not match ${variant.id} (family ${variant.family})`,
          { nodeId: node.id, field: `${at}/type`, hint: `Use type ${variant.family}` },
        ),
      );
    }
    if (
      node.tier !== undefined &&
      !bundles.catalog.tiers.some((tier) => tier.variant === variant.id && tier.id === node.tier)
    ) {
      const tiers = bundles.catalog.tiers
        .filter((tier) => tier.variant === variant.id)
        .map((tier) => tier.id);
      issues.push(
        issue(
          'E_CONFIG_RANGE',
          'error',
          'V1',
          `Tier ${node.tier} does not belong to ${variant.id}`,
          {
            nodeId: node.id,
            field: `${at}/tier`,
            hint:
              tiers.length > 0 ? `Choose one of ${tiers.join(', ')}` : `${variant.id} has no tiers`,
          },
        ),
      );
    }
    const config = { ...variant.defaults, ...node.config };
    for (const problem of configProblems(variant.configSchema, config)) {
      issues.push(
        issue(
          'E_CONFIG_RANGE',
          'error',
          'V1',
          `${variant.id} config${problem.key === null ? '' : ` ${problem.key}`}: ${problem.message}`,
          {
            nodeId: node.id,
            field: problem.key === null ? `${at}/config` : `${at}/config/${problem.key}`,
          },
        ),
      );
    }
  });
  return issues;
}

function v2Entry(doc: ArchitectureDoc, bundles: Bundles): Issue[] {
  const entries = new Set(
    bundles.catalog.variants
      .filter((variant) => variant.role === 'entry')
      .map((variant) => variant.id),
  );
  return doc.nodes.some((node) => entries.has(node.variant))
    ? []
    : [
        issue(
          'E_NO_ENTRY',
          'error',
          'V2',
          'The graph has no entry node (client, batch source or scheduler)',
          { hint: 'Add a client or another traffic source' },
        ),
      ];
}

function v3Edges(doc: ArchitectureDoc, bundles: Bundles): Issue[] {
  const issues: Issue[] = [];
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const variants = new Map(bundles.catalog.variants.map((variant) => [variant.id, variant]));
  const seen = new Set<string>();
  doc.edges.forEach((edge, index) => {
    const at = `/edges/${String(index)}`;
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (source === undefined || target === undefined) {
      issues.push(
        issue('E_DANGLING_EDGE', 'error', 'V3', `Edge ${edge.id} references a missing node`, {
          edgeId: edge.id,
          field: `${at}/${source === undefined ? 'source' : 'target'}`,
        }),
      );
      return;
    }
    if (edge.source === edge.target) {
      issues.push(
        issue('E_SELF_LOOP', 'error', 'V3', `Edge ${edge.id} connects ${edge.source} to itself`, {
          edgeId: edge.id,
          field: at,
        }),
      );
      return;
    }
    const key = `${edge.source}\u0000${edge.target}\u0000${edge.mode}`;
    if (seen.has(key)) {
      issues.push(
        issue(
          'E_DUP_EDGE',
          'error',
          'V3',
          `Edge ${edge.id} duplicates another ${edge.mode} edge from ${edge.source} to ${edge.target}`,
          { edgeId: edge.id, field: at },
        ),
      );
      return;
    }
    seen.add(key);
    const from = variants.get(source.variant);
    const to = variants.get(target.variant);
    if (from === undefined || to === undefined) {
      return; // V1 reports the unknown variant
    }
    const verdict = resolveEdgeRule(bundles.catalog.edgeRules, from, to, edge.mode);
    if (!verdict.ok) {
      const hint =
        verdict.allowedModes.length > 0
          ? `${from.role} → ${to.role} allows only ${verdict.allowedModes.join(' or ')}`
          : `No rule connects ${from.id} (${from.role}) to ${to.id} (${to.role})`;
      issues.push(
        issue(
          'E_EDGE_PAIR',
          'error',
          'V3',
          `Edge ${edge.id} (${edge.mode}) is not allowed from ${source.id} to ${target.id}`,
          { edgeId: edge.id, field: `${at}/mode`, hint },
        ),
      );
    }
  });
  return issues;
}

function reachable(graph: ResolvedGraph): Set<string> {
  const seen = new Set<string>();
  const stack = [...graph.nodes.values()]
    .filter((node) => node.variant.role === 'entry')
    .map((node) => node.id);
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) {
      continue;
    }
    seen.add(id);
    for (const edge of graph.out.get(id) ?? []) {
      stack.push(edge.target);
    }
  }
  return seen;
}

function v8Workload(doc: ArchitectureDoc): Issue[] {
  const issues: Issue[] = [];
  const range = (ok: boolean, field: string, message: string) => {
    if (!ok) {
      issues.push(issue('E_WORKLOAD_RANGE', 'error', 'V8', message, { field }));
    }
  };
  const { workload, constraints } = doc;
  range(
    workload.rps >= 0 && workload.rps <= DOC_LIMITS.workload.rpsMax,
    '/workload/rps',
    `RPS must be between 0 and ${String(DOC_LIMITS.workload.rpsMax)}`,
  );
  range(
    workload.readShare >= 0 && workload.readShare <= 1,
    '/workload/readShare',
    'Read share must be between 0 and 1',
  );
  range(
    workload.payloadKB > 0 && workload.payloadKB <= DOC_LIMITS.workload.payloadKBMax,
    '/workload/payloadKB',
    `Payload must be above 0 and at most ${String(DOC_LIMITS.workload.payloadKBMax)} KB`,
  );
  if (workload.peak !== undefined) {
    const { multiplier, durationSec, perMonth } = workload.peak;
    range(multiplier >= 1, '/workload/peak/multiplier', 'Peak multiplier must be at least 1');
    range(durationSec >= 0, '/workload/peak/durationSec', 'Peak duration cannot be negative');
    range(
      perMonth >= 0 && isInt(perMonth),
      '/workload/peak/perMonth',
      'Peaks per month must be a whole number ≥ 0',
    );
    range(
      durationSec * perMonth <= SECONDS_PER_MONTH,
      '/workload/peak',
      'Total peak time cannot exceed the month',
    );
  }
  if (workload.asyncTargetSec !== undefined) {
    range(
      workload.asyncTargetSec > 0,
      '/workload/asyncTargetSec',
      'The async target must be above 0',
    );
  }
  const fileEdges = doc.edges.some((edge) => edge.batchUnit === 'file');
  if (workload.batch !== undefined) {
    const { records, windowSec, runsPerMonth, recordsPerFile } = workload.batch;
    range(
      records >= 0 && isInt(records),
      '/workload/batch/records',
      'Batch records must be a whole number ≥ 0',
    );
    range(windowSec > 0, '/workload/batch/windowSec', 'The batch window must be above 0');
    range(
      runsPerMonth >= 0 && isInt(runsPerMonth),
      '/workload/batch/runsPerMonth',
      'Runs per month must be a whole number ≥ 0',
    );
    range(
      windowSec * runsPerMonth <= SECONDS_PER_MONTH,
      '/workload/batch',
      'Batch windows must fit in the month',
    );
    if (recordsPerFile !== undefined || fileEdges) {
      range(
        recordsPerFile !== undefined && recordsPerFile >= 1 && isInt(recordsPerFile),
        '/workload/batch/recordsPerFile',
        'File edges need a whole number of records per file ≥ 1',
      );
    }
  } else if (fileEdges) {
    range(false, '/workload/batch', 'File edges need a batch workload with recordsPerFile');
  }
  range(
    constraints.monthlyBudgetUsd >= 0,
    '/constraints/monthlyBudgetUsd',
    'The budget cannot be negative',
  );
  range(
    constraints.maxLatencyMs >= 0,
    '/constraints/maxLatencyMs',
    'The latency target cannot be negative',
  );
  return issues;
}

function v9EdgeRanges(doc: ArchitectureDoc): Issue[] {
  const issues: Issue[] = [];
  doc.edges.forEach((edge, index) => {
    const at = `/edges/${String(index)}`;
    const routing = (ok: boolean, field: string, message: string) => {
      if (!ok) {
        issues.push(
          issue('E_ROUTING', 'error', 'V9', message, { edgeId: edge.id, field: `${at}/${field}` }),
        );
      }
    };
    const config = (ok: boolean, field: string, message: string) => {
      if (!ok) {
        issues.push(
          issue('E_CONFIG_RANGE', 'error', 'V9', message, {
            edgeId: edge.id,
            field: `${at}/${field}`,
          }),
        );
      }
    };
    if (edge.weight !== undefined)
      routing(edge.weight >= 0, 'weight', 'A split weight cannot be negative');
    for (const cls of ['read', 'write'] as const) {
      const share = edge.share?.[cls];
      if (share !== undefined)
        routing(
          share >= 0 && share <= 1,
          `share/${cls}`,
          'A fan-out share must be between 0 and 1',
        );
    }
    if (edge.retry !== undefined) {
      config(
        edge.retry.failureRate >= 0 && edge.retry.failureRate <= 1,
        'retry/failureRate',
        'A failure rate must be between 0 and 1',
      );
      config(
        isInt(edge.retry.maxRetries) &&
          edge.retry.maxRetries >= 0 &&
          edge.retry.maxRetries <= DOC_LIMITS.edge.maxRetriesMax,
        'retry/maxRetries',
        `Retries must be a whole number from 0 to ${String(DOC_LIMITS.edge.maxRetriesMax)}`,
      );
    }
    if (edge.callsPerRequest !== undefined) {
      config(
        edge.callsPerRequest > 0 && edge.callsPerRequest <= DOC_LIMITS.edge.callsPerRequestMax,
        'callsPerRequest',
        `Calls per request must be above 0 and at most ${String(DOC_LIMITS.edge.callsPerRequestMax)}`,
      );
    }
    if (edge.hopLatencyMs !== undefined)
      config(edge.hopLatencyMs >= 0, 'hopLatencyMs', 'Hop latency cannot be negative');
    if (edge.payloadKB !== undefined)
      config(
        edge.payloadKB > 0 && edge.payloadKB <= DOC_LIMITS.workload.payloadKBMax,
        'payloadKB',
        'An edge payload must be above 0 and at most 10,240 KB',
      );
  });
  return issues;
}

function v10Scaling(doc: ArchitectureDoc, graph: ResolvedGraph): Issue[] {
  const issues: Issue[] = [];
  doc.nodes.forEach((spec, index) => {
    const autoscaling = spec.policies?.autoscaling;
    const node = graph.nodes.get(spec.id);
    if (autoscaling === undefined || node === undefined) {
      return;
    }
    const field = `/nodes/${String(index)}/policies/autoscaling`;
    if (!node.variant.archetype.startsWith('pool.')) {
      issues.push(
        issue('E_CONFIG_RANGE', 'error', 'V10', `${node.variant.id} does not autoscale`, {
          nodeId: spec.id,
          field,
        }),
      );
      return;
    }
    const { min, max, target } = autoscaling;
    if (!(isInt(min) && isInt(max) && min >= 1 && min <= max && target >= 0.1 && target <= 0.95)) {
      issues.push(
        issue(
          'E_CONFIG_RANGE',
          'error',
          'V10',
          'Autoscaling needs whole numbers 1 ≤ min ≤ max and a target from 0.1 to 0.95',
          { nodeId: spec.id, field },
        ),
      );
    }
  });
  return issues;
}

function v11Limits(doc: ArchitectureDoc, graph: ResolvedGraph): Issue[] {
  const issues: Issue[] = [];
  doc.nodes.forEach((spec, index) => {
    const node = graph.nodes.get(spec.id);
    if (node === undefined) {
      return;
    }
    const { limits } = node.variant;
    const at = `/nodes/${String(index)}/config`;
    const item = num(node.config['itemSizeKB'], doc.workload.payloadKB);
    if (limits.maxItemKB !== undefined && item > limits.maxItemKB) {
      issues.push(
        issue(
          'E_LIMIT',
          'error',
          'V11',
          `Item size ${String(item)} KB exceeds the ${node.variant.id} maximum of ${String(limits.maxItemKB)} KB`,
          { nodeId: spec.id, field: `${at}/itemSizeKB` },
        ),
      );
    }
    const duration = node.config['durationMs'];
    if (
      limits.maxDurationMs !== undefined &&
      typeof duration === 'number' &&
      duration > limits.maxDurationMs
    ) {
      issues.push(
        issue(
          'E_LIMIT',
          'error',
          'V11',
          `Duration ${String(duration)} ms exceeds the ${node.variant.id} maximum of ${String(limits.maxDurationMs)} ms`,
          { nodeId: spec.id, field: `${at}/durationMs` },
        ),
      );
    }
  });
  doc.edges.forEach((spec, index) => {
    const target = graph.nodes.get(spec.target);
    const max = target?.variant.limits.maxPayloadKB;
    const payload = spec.payloadKB ?? doc.workload.payloadKB;
    if (target !== undefined && max !== undefined && payload > max) {
      issues.push(
        issue(
          'E_LIMIT',
          'error',
          'V11',
          `Payload ${String(payload)} KB exceeds the ${target.variant.id} maximum of ${String(max)} KB`,
          {
            edgeId: spec.id,
            field:
              spec.payloadKB === undefined
                ? '/workload/payloadKB'
                : `/edges/${String(index)}/payloadKB`,
          },
        ),
      );
    }
  });
  return issues;
}

/** V5–V7 and the routing part of V9 need the resolved graph; flow-based checks need an acyclic graph. */
function graphRules(doc: ArchitectureDoc, bundles: Bundles, graph: ResolvedGraph): Issue[] {
  const issues: Issue[] = [];
  const { order, cyclic } = topologicalOrder(graph);
  if (cyclic.length > 0) {
    issues.push(
      issue('E_CYCLE', 'error', 'V4', `The graph has a cycle through ${cyclic.join(', ')}`, {
        hint: 'Remove one edge of the cycle, or make the return path async through a queue',
      }),
    );
  }
  const reached = reachable(graph);
  for (const node of graph.nodes.values()) {
    if (!reached.has(node.id)) {
      issues.push(
        issue(
          'W_UNREACHABLE',
          'warning',
          'V5',
          `${node.id} is not reachable from an entry node; it is idle but still costed`,
          { nodeId: node.id },
        ),
      );
    }
  }
  for (const node of graph.nodes.values()) {
    if (node.variant.role !== 'buffer' || node.config['role'] === 'deadLetter') {
      continue;
    }
    const hasArrivals = (graph.in.get(node.id) ?? []).length > 0;
    const hasConsumer = (graph.out.get(node.id) ?? []).length > 0;
    if (hasArrivals && !hasConsumer) {
      issues.push(
        issue(
          'W_NO_CONSUMER',
          'warning',
          'V6',
          `${node.id} receives messages but nothing consumes them`,
          { nodeId: node.id, hint: 'Add a worker, or mark the queue as a dead-letter queue' },
        ),
      );
    }
  }
  // V7: cached reads need a backing path (explicit, or the one store R-CA can infer).
  for (const node of graph.nodes.values()) {
    if (node.variant.role !== 'cache') {
      continue;
    }
    const backing = graph.backing.get(node.id) ?? [];
    if (backing.length === 0 && num(node.config['hitRatio'], 0.75) < 1) {
      issues.push(
        issue(
          'E_CACHE_NO_BACKING',
          'error',
          'V7',
          `${node.id} has no backing store for its misses`,
          {
            nodeId: node.id,
            hint: 'Add an explicit cache → store edge, or let the caller also call exactly one store',
          },
        ),
      );
    }
    const writePolicy = node.config['writePolicy'];
    const storeEdges = (graph.out.get(node.id) ?? []).filter(
      (edge) => edge.id !== null && graph.nodes.get(edge.target)?.variant.role === 'store',
    );
    const asyncWrite = storeEdges.some((edge) => edge.mode === 'async');
    const syncWrite = storeEdges.some((edge) => edge.mode === 'sync' && edge.carries.write);
    const mismatch =
      (writePolicy === 'write-through' && !syncWrite) ||
      (writePolicy === 'write-behind' && !asyncWrite) ||
      (writePolicy !== 'write-behind' && asyncWrite);
    if (mismatch) {
      const want =
        writePolicy === 'write-through'
          ? 'a sync cache → store write edge'
          : writePolicy === 'write-behind'
            ? 'an async cache → store write edge'
            : 'no async cache → store edge (only write-behind writes asynchronously)';
      issues.push(
        issue(
          'E_CACHE_WRITE_ROUTE',
          'error',
          'V7',
          `${node.id} uses ${String(writePolicy)}, which needs ${want}`,
          { nodeId: node.id },
        ),
      );
    }
  }
  if (cyclic.length === 0) {
    const flows = propagate(graph, order, doc.workload, doc.workload.rps);
    const writesInto = (id: string) => flows.offered.get(id)?.write ?? 0;
    for (const node of graph.nodes.values()) {
      if (
        node.variant.role !== 'cache' ||
        (node.config['writePolicy'] ?? 'invalidate') !== 'invalidate'
      ) {
        continue;
      }
      // Invalidate needs a separate caller → store write path when the cache or its callers receive writes
      // (ARCHITECTURE errata 2026-12-18): a read-only lookup cache needs none.
      for (const edge of graph.in.get(node.id) ?? []) {
        const caller = edge.source;
        if (writesInto(caller) <= 0 && !edge.carries.write) {
          continue;
        }
        for (const store of graph.backing.get(node.id) ?? []) {
          const writePath = (graph.out.get(caller) ?? []).some(
            (out) => out.target === store && out.carries.write,
          );
          if (!writePath) {
            issues.push(
              issue(
                'E_NO_WRITE_PATH',
                'error',
                'V7',
                `${caller} writes data that ${node.id} caches, but nothing writes it to ${store}`,
                { nodeId: node.id, hint: `Add a write edge from ${caller} to ${store}` },
              ),
            );
          }
        }
      }
    }
    // V9: every offered class has a route; split weights have a positive sum.
    for (const node of graph.nodes.values()) {
      const offered = flows.offered.get(node.id);
      const outEdges = graph.out.get(node.id) ?? [];
      for (const cls of ['read', 'write'] as const) {
        const amount =
          node.variant.archetype === 'source' ? (offered?.[cls] ?? 0) : (offered?.[cls] ?? 0);
        const forwards =
          node.variant.archetype === 'source' || isForwarding(node.variant.archetype);
        const carrying = outEdges.filter((edge) => edge.carries[cls]);
        if (forwards && amount > 0 && carrying.length === 0) {
          issues.push(
            issue(
              'E_ROUTING',
              'error',
              'V9',
              `${node.id} receives ${cls}s but has no edge that carries them`,
              { nodeId: node.id },
            ),
          );
        }
        const split = carrying.filter(
          (edge) => edge.routing[cls] !== 'fanout' && edge.share[cls] === undefined,
        );
        const explicit = doc.edges.filter(
          (edge) => edge.source === node.id && edge.weight !== undefined,
        );
        const total = split.reduce((sum, edge) => sum + edge.weight, 0);
        if (split.length > 0 && total <= 0) {
          issues.push(
            issue('E_ROUTING', 'error', 'V9', `The split weights out of ${node.id} add up to 0`, {
              nodeId: node.id,
            }),
          );
        } else if (explicit.length > 0 && split.length > 0 && total !== 1 && cls === 'read') {
          issues.push(
            issue(
              'I_WEIGHTS_NORMALISED',
              'info',
              'V9',
              `The split weights out of ${node.id} add up to ${String(total)}; they are normalised`,
              { nodeId: node.id },
            ),
          );
        }
      }
    }
  }
  for (const cache of graph.impliedCaches) {
    issues.push(
      issue(
        'I_CACHE_ASIDE',
        'info',
        'R-CA',
        `${cache}'s misses are routed to its caller's store (cache-aside)`,
        { nodeId: cache },
      ),
    );
  }
  return issues;
}

/** CONTRACTS §8 validate(doc, bundles): G1/G2 issues, errors first by rule. */
export function validate(doc: ArchitectureDoc, bundles: Bundles): Issue[] {
  const structural = [
    ...v1Catalog(doc, bundles),
    ...v2Entry(doc, bundles),
    ...v3Edges(doc, bundles),
  ];
  const ranges = [...v8Workload(doc), ...v9EdgeRanges(doc)];
  const graph = resolveGraph(doc, bundles);
  const blocking = structural.some((item) => item.severity === 'error');
  const graphIssues = blocking ? [] : graphRules(doc, bundles, graph);
  return [
    ...structural,
    ...graphIssues,
    ...ranges,
    ...v10Scaling(doc, graph),
    ...v11Limits(doc, graph),
  ];
}
