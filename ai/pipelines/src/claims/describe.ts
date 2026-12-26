import { type ArchitectureDoc, type Bundles, sendsEmail, standInOf } from '@systemcraft/domain';
import { designGraph, type DesignGraph, type GEdge, type GNode } from '@systemcraft/knowledge';

// AIA-12 (module 11 §2.10): what a design is made of, written by code from the saved design. No model writes or reads
// these sentences, so a component is never given a technology, size or connection it does not have.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (items: readonly string[]): string =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** The technology of a component, or what it stands for when the palette has no component of its own. */
export function technologyOf(node: GNode): string {
  const standIn = standInOf(node.spec);
  const label = node.variant?.label ?? node.spec.variant;
  if (sendsEmail(node.spec)) return `${label}, sending email`;
  if (!standIn) return label;
  const name = standIn.label.charAt(0).toLowerCase() + standIn.label.slice(1);
  return standIn.role === 'sink'
    ? `${name}, run by another company`
    : `${name}, drawn with ${label}`;
}

/** What each kind of component is for, in one general sentence. */
const PURPOSE: Readonly<Record<string, string>> = {
  cdn: 'A CDN answers cacheable requests close to users, so fewer reach the servers.',
  loadBalancer: 'A load balancer spreads requests over the instances behind it.',
  apiGateway:
    'An API gateway is the front door: it routes requests and can limit or authorise them.',
  waf: 'A web application firewall blocks unwanted requests before they reach a service.',
  cache: 'A cache answers repeated reads, so fewer of them reach the database.',
  queue: 'A queue holds work until a worker is ready, which smooths out bursts.',
  stream: 'A stream keeps events in order, so several consumers can read them at their own pace.',
  pubsub: 'A topic passes each message on to every subscriber.',
  worker: 'A worker handles background work, so users do not wait for it.',
};

const DEPLOYMENT: Readonly<Record<string, string>> = {
  singleAz: 'in one availability zone',
  multiAzInstance: 'with a standby in a second availability zone',
  multiAzCluster: 'as a cluster across availability zones',
};
const CAPACITY: Readonly<Record<string, string>> = {
  onDemand: 'on-demand capacity',
  provisioned: 'provisioned capacity',
};

/** The settings that say how big a component is and how it runs. */
function settingsOf(node: GNode): string[] {
  const { config, spec, policies } = node;
  // Another company's system has no size of ours: its settings only stand for the provider's limit.
  if (standInOf(spec)?.role === 'sink') return [];
  const out: string[] = [];
  const count = (key: string, one: string, many?: string, always = false) => {
    const n = num(config[key]);
    if (n !== null && (always || n > 0)) out.push(plural(n, one, many));
  };
  if (spec.tier) out.push(`size ${spec.tier}`);
  const scaling = policies.autoscaling;
  if (scaling) out.push(`${scaling.min} to ${scaling.max} instances, scaling with traffic`);
  else count('replicas', 'instance');
  if (config['engine'] === 'valkey') out.push('Valkey engine');
  count('shards', 'shard');
  count('brokers', 'broker');
  if (node.family === 'cache') count('replicasPerShard', 'replica per shard', 'replicas per shard');
  count('readReplicas', 'read replica');
  const deployment = DEPLOYMENT[String(config['deployment'])];
  if (deployment) out.push(deployment);
  const capacity = CAPACITY[String(config['capacityMode'])];
  if (capacity) out.push(capacity);
  const hits = num(config['hitRatio']);
  if (hits !== null) out.push(`${Number((hits * 100).toFixed(1))}% of reads served from it`);
  const memory = num(config['memoryMB']);
  if (memory !== null) out.push(`${memory} MB of memory`);
  const storage = num(config['storageGB']);
  if (storage !== null) out.push(`${storage} GB of storage`);
  if (config['dlq'] === true) out.push('with a dead-letter queue');
  return out;
}

const carried = (edge: GEdge): string =>
  edge.carriesReads && edge.deliversWrites
    ? 'reads and writes'
    : edge.deliversWrites
      ? 'writes'
      : 'reads';

/** "reads and writes from A and B", one phrase for each kind of traffic. */
function connections(g: DesignGraph, edges: readonly GEdge[], end: 'source' | 'target'): string {
  const kinds = new Map<string, string[]>();
  for (const edge of edges) {
    const kind = `${carried(edge)}${edge.sync ? '' : ' in the background'}`;
    const name = g.node(edge[end])!.spec.label;
    kinds.set(kind, [...new Set([...(kinds.get(kind) ?? []), name])]);
  }
  return list(
    [...kinds].map(([kind, names]) => `${kind} ${end === 'source' ? 'from' : 'to'} ${list(names)}`),
  );
}

function describeNode(g: DesignGraph, node: GNode): string {
  const { label } = node.spec;
  const technology = technologyOf(node);
  const what = [
    ...(technology.toLowerCase() === label.toLowerCase() ? [] : [technology]),
    ...settingsOf(node),
  ].join(', ');
  const sentences = [what ? `${label}: ${what}.` : `${label}.`];
  const [from, to] = [
    connections(g, g.in(node.id), 'source'),
    connections(g, g.out(node.id), 'target'),
  ];
  if (from) sentences.push(`It receives ${from}.`);
  if (to) sentences.push(`It sends ${to}.`);
  return sentences.join(' ');
}

/** The asked components, one line each, in the order of the plan. */
export function describeComponents(
  doc: ArchitectureDoc,
  nodeIds: readonly string[],
  bundles: Bundles,
): string {
  const g = designGraph(doc, bundles);
  const nodes = nodeIds.flatMap((id) => g.node(id) ?? []);
  const lines = nodes.map((node) => describeNode(g, node));
  // One component on its own also gets what a part like it is for.
  const [only] = nodes;
  if (nodes.length === 1 && only) {
    const purpose = PURPOSE[only.family];
    return purpose ? `${lines[0]} ${purpose}` : lines[0]!;
  }
  return lines.map((line) => `• ${line}`).join('\n');
}

/** The whole design: its size, then every component with its technology under the palette's own groups. */
export function describeDesign(doc: ArchitectureDoc, bundles: Bundles): string {
  const g = designGraph(doc, bundles);
  const families = [...bundles.catalog.families].sort((a, b) => a.order - b.order);
  const groups = new Map<string, string[]>();
  const order = (node: GNode) => {
    const at = families.findIndex((f) => f.id === node.family);
    return at < 0 ? families.length : at;
  };
  for (const node of [...g.list()].sort((a, b) => order(a) - order(b) || a.index - b.index)) {
    const family = families.find((f) => f.id === node.family)?.label ?? 'Outside and scheduled';
    const technology = technologyOf(node);
    const { label } = node.spec;
    groups.set(family, [
      ...(groups.get(family) ?? []),
      technology.toLowerCase() === label.toLowerCase() ? label : `${label} (${technology})`,
    ]);
  }
  return [
    `This design has ${plural(doc.nodes.length, 'component')} and ${plural(doc.edges.length, 'connection')}.`,
    ...[...groups].map(([family, names]) => `• ${family}: ${names.join('; ')}.`),
  ].join('\n');
}
