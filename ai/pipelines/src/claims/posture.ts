import type {
  ArchitectureDoc,
  Bundles,
  ChecklistRule,
  ComputedFinding,
  PolicyContext,
  ReviewTopic,
  ValidResult,
} from '@systemcraft/domain';
import {
  designGraph,
  type DesignGraph,
  entriesWithoutDurableWrites,
  entryToCompute,
  type GNode,
  hasDeadLetter,
  isDatabase,
  isDeadLetter,
  isDistributedCache,
  isEntry,
  isFilter,
  isGateway,
  isLimiter,
  isMultiAz,
  isPublicEntry,
  isQueue,
  isStatefulTier,
  isStatelessInstanceTier,
  isStore,
  tenantRateLimits,
} from '@systemcraft/knowledge';

// AIA-12 (module 11 §2.10): what a saved design shows about security, reliability and so on. Code sorts it into what is
// in place, what to check and what no diagram can show. It never concludes that a design is secure or reliable.

export const TOPIC_LABEL: Readonly<Record<ReviewTopic, string>> = {
  security: 'Security',
  reliability: 'Reliability',
  data_safety: 'Data safety',
  tenant_isolation: 'Tenant isolation',
  operations: 'Operations',
};

/** The checklist rules (G5) and reviewer questions (J1–J8) that belong to each topic. */
const RULES: Readonly<Record<ReviewTopic, readonly string[]>> = {
  security: ['SEC-01', 'SEC-02'],
  reliability: ['REL-01', 'REL-03', 'REL-05', 'REL-06', 'SCL-04', 'SCL-07', 'SCL-08'],
  // A store in one zone can lose what it holds with that zone, so REL-01 is about data as well.
  data_safety: ['REL-01', 'REL-02', 'REL-04', 'DATA-01', 'DATA-02'],
  tenant_isolation: ['TEN-01', 'TEN-02'],
  operations: ['OPS-01', 'SCL-05'],
};
const QUESTIONS: Readonly<Record<ReviewTopic, readonly string[]>> = {
  security: ['J6'],
  reliability: ['J3'],
  data_safety: ['J1', 'J2', 'J4'],
  tenant_isolation: ['J5'],
  operations: ['J7', 'J8'],
};

/** What to look up for the explanation of each topic. */
export const TOPIC_DIMENSIONS: Readonly<Record<ReviewTopic, readonly string[]>> = {
  security: ['security', 'wafAuth', 'authThrottling'],
  reliability: ['reliability', 'availability', 'blastRadius'],
  data_safety: ['durability', 'consistency', 'idempotency', 'dlqHandling'],
  tenant_isolation: ['security', 'throttlingRisk', 'blastRadius'],
  operations: ['effort', 'reliability'],
};

const UNSEEN: Readonly<Record<ReviewTopic, string>> = {
  security:
    'encryption in transit and at rest, how secrets are stored, network rules and access permissions',
  reliability: 'whether failover has been tested, and how releases are rolled back',
  data_safety: 'the backup schedule, and whether a restore has been tested',
  tenant_isolation: 'whether every query and cached entry really uses the tenant key',
  operations: 'metrics, logs, traces and alerts, and who responds to them',
};

export interface Posture {
  topic: ReviewTopic;
  /** Read from the design: each statement is true of it as drawn. */
  inPlace: string[];
  toCheck: string[];
  /** Open findings of the last AI review about this topic. */
  reviewed: ComputedFinding[];
  notShown: string;
  /** The topic does not arise in this design: why, in one sentence. */
  notApplicable?: string;
}

const label = (n: GNode) => n.spec.label;
const names = (nodes: readonly GNode[]): string => {
  const all = [...new Set(nodes.map(label))];
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
};
/** The verb that agrees with `names(nodes)`. */
const verb = (nodes: readonly GNode[], one: string, many: string): string =>
  new Set(nodes.map(label)).size === 1 ? one : many;
const isMultiTenant = (g: DesignGraph, policy: PolicyContext): boolean =>
  policy.traits.includes('multi_tenant') ||
  g.doc.workload.tenants !== undefined ||
  g.list().some((n) => typeof n.config['isolation'] === 'string');

type Shown = Pick<Posture, 'inPlace' | 'toCheck'>;

function security(g: DesignGraph): Shown {
  const inPlace: string[] = [];
  const toCheck: string[] = [];
  const guards = (trail: ReturnType<typeof entryToCompute>[number]) =>
    trail.map((e) => g.node(e.target)!).filter((n) => isGateway(n) || isFilter(n) || isLimiter(n));
  const trails = entryToCompute(g);
  const guarded = trails.length > 0 && trails.every((t) => guards(t).length > 0);
  if (guarded) {
    inPlace.push(
      `Public traffic passes ${names(trails.flatMap(guards))} before it reaches a service.`,
    );
  }
  const clients = g.list().filter(isPublicEntry);
  const databases = g.list().filter(isDatabase);
  if (
    clients.length > 0 &&
    databases.length > 0 &&
    !clients.some((c) => g.out(c.id).some((e) => isDatabase(g.node(e.target)!)))
  ) {
    inPlace.push('No client connects to a database directly.');
  }
  // An entry with no guard at all is SEC-01's to report.
  if (guarded && !g.list().some(isFilter)) {
    toCheck.push('There is no web application firewall (WAF) in front of the public entry.');
  }
  if (clients.length > 0) {
    const gateways = g.list().filter(isGateway);
    const checked = gateways.filter(
      (n) => typeof n.config['authoriser'] === 'string' && n.config['authoriser'] !== 'none',
    );
    if (checked.length > 0)
      inPlace.push(`${names(checked)} ${verb(checked, 'checks', 'check')} who is calling.`);
    else toCheck.push('The design does not record how callers sign in or are authorised.');
    const keyed = gateways.filter((n) => n.config['apiKeys'] === true && !checked.includes(n));
    if (keyed.length > 0) {
      toCheck.push(
        `${names(keyed)} ${verb(keyed, 'uses', 'use')} API keys, which identify callers but do not authenticate them.`,
      );
    }
  }
  return { inPlace, toCheck };
}

function reliability(g: DesignGraph): Shown {
  const inPlace: string[] = [];
  const stores = g.list().filter(isStatefulTier).filter(isMultiAz);
  if (stores.length > 0)
    inPlace.push(`${names(stores)} can lose one availability zone and stay up.`);
  const services = g.list().filter(isStatelessInstanceTier).filter(isMultiAz);
  if (services.length > 0)
    inPlace.push(`${names(services)} ${verb(services, 'runs', 'run')} more than one instance.`);
  return { inPlace, toCheck: [] };
}

function dataSafety(g: DesignGraph): Shown {
  const inPlace: string[] = [];
  if (
    g.list().some(isEntry) &&
    g.list().some(isStore) &&
    entriesWithoutDurableWrites(g).length === 0
  ) {
    inPlace.push('Every write reaches durable storage or a durable queue.');
  }
  const queues = g.list().filter((n) => isQueue(n) && !isDeadLetter(n) && hasDeadLetter(g, n));
  if (queues.length > 0) {
    inPlace.push(
      `${names(queues)} ${verb(queues, 'sets', 'set')} aside messages that keep failing, so they are not lost.`,
    );
  }
  return { inPlace, toCheck: [] };
}

function tenantIsolation(
  g: DesignGraph,
  policy: PolicyContext,
  bundles: Bundles,
  result: ValidResult,
): Shown {
  const inPlace: string[] = [];
  const toCheck: string[] = [];
  const shared = g.list().filter((n) => isStore(n) || isDistributedCache(n));
  const keyed = shared.filter(
    (n) => typeof n.config['tenantKey'] === 'string' && n.config['tenantKey'] !== '',
  );
  const silo = shared.filter((n) => n.config['isolation'] === 'silo');
  const unset = shared.filter((n) => typeof n.config['isolation'] !== 'string');
  if (silo.length > 0)
    inPlace.push(`${names(silo)} ${verb(silo, 'is', 'are')} separate for each tenant.`);
  if (keyed.length > 0)
    inPlace.push(`${names(keyed)} ${verb(keyed, 'is', 'are')} shared, with a tenant key set.`);
  if (unset.length > 0)
    toCheck.push(`${names(unset)} ${verb(unset, 'has', 'have')} no tenant isolation setting.`);
  if (tenantRateLimits({ doc: g.doc, result, policy, bundles, g }).status === 'pass') {
    inPlace.push('Each tenant has its own request limit, so one cannot take all the capacity.');
  }
  return { inPlace, toCheck };
}

/** Who waits for a component that is down: the callers on its synchronous connections. */
function outageOf(g: DesignGraph, node: GNode): string[] {
  const callers = g
    .in(node.id)
    .filter((e) => e.sync)
    .map((e) => g.node(e.source)!);
  return callers.length === 0
    ? []
    : [`While ${label(node)} is down, calls to it from ${names(callers)} fail.`];
}

/** One rule, whatever number of components broke it, in the words of the reviewed checklist. */
function brokenRules(
  topic: ReviewTopic,
  findings: readonly ComputedFinding[],
  rules: readonly ChecklistRule[],
  g: DesignGraph,
): string[] {
  return RULES[topic].flatMap((ruleId) => {
    const rule = rules.find((r) => r.ruleId === ruleId);
    const hits = findings.filter((f) => f.item === ruleId);
    if (!rule || hits.length === 0) return [];
    const nodes = hits.flatMap((f) => f.nodeIds).flatMap((id) => g.node(id) ?? []);
    const where = names(nodes);
    const down = ruleId === 'REL-01' ? nodes.flatMap((n) => outageOf(g, n)) : [];
    return [
      [`${rule.condition}${where ? `: ${where}` : ''}. ${rule.fix.text}.`, ...down].join(' '),
    ];
  });
}

export function postureOf(
  topics: readonly ReviewTopic[],
  doc: ArchitectureDoc,
  result: ValidResult,
  policy: PolicyContext,
  bundles: Bundles,
  rules: readonly ChecklistRule[],
  found: readonly ComputedFinding[],
  reviewed: readonly ComputedFinding[],
): Posture[] {
  const g = designGraph(doc, bundles);
  // A review of everything says nothing about tenants when the design has none.
  const asked =
    topics.length > 1 && !isMultiTenant(g, policy)
      ? topics.filter((t) => t !== 'tenant_isolation')
      : topics;
  return asked.map((topic) => {
    if (topic === 'tenant_isolation' && !isMultiTenant(g, policy)) {
      return {
        topic,
        inPlace: [],
        toCheck: [],
        reviewed: [],
        notShown: UNSEEN[topic],
        notApplicable:
          'This design does not say that several customers share it, so there is no separation between them to check. If they do, set "Tenant isolation" on each database and cache.',
      };
    }
    const shown: Shown = {
      security: () => security(g),
      reliability: () => reliability(g),
      data_safety: () => dataSafety(g),
      tenant_isolation: () => tenantIsolation(g, policy, bundles, result),
      operations: () => ({ inPlace: [], toCheck: [] }),
    }[topic]();
    return {
      topic,
      inPlace: shown.inPlace,
      toCheck: [...brokenRules(topic, found, rules, g), ...shown.toCheck],
      reviewed: reviewed.filter((f) => QUESTIONS[topic].includes(f.item)),
      notShown: UNSEEN[topic],
    };
  });
}
