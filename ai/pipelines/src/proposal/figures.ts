import {
  type ArchitectureDoc,
  type CatalogBundle,
  type G0Report,
  type InputOrigins,
  isOutside,
  type NodeSpec,
  toPointer,
} from '@systemcraft/domain';
import { NO_INPUT, type OutsideCalls, unreadFigures } from '@systemcraft/quality';

// AIA-03 (§2.7, errata 2026-12-27): figures of the requirement that belong to a part of the design rather than to its
// workload: how long each outside service takes, what one record costs, and the records inside the files of a load.
// What finds no place is named on the draft, so that a verdict never seems to cover it.

export interface Figures {
  outside: OutsideCalls;
  /** The work one record or message takes. */
  itemWorkMs?: number;
  /** The words around it, the nearest first: they name the worker when there are several. */
  itemWorkWords?: readonly string[];
  /** How much of the reading opens a file. */
  filesOpened?: { value: number; stated: boolean } | null;
  /** How much of the work goes to one item. */
  hotKeyShare?: number;
  /** How much of the traffic a kind of people makes. */
  people?: readonly { value: number; words: string }[];
  /** The text gives no reason for API keys, usage plans or checked requests. */
  plainGateway?: boolean;
  /** Messages are what the system is for, so their path is no side path. */
  messagesAreTheWork?: boolean;
}
type Graph = { doc: ArchitectureDoc; inputOrigins: InputOrigins };
type Variants = Pick<CatalogBundle, 'variants'>;

/** Words that say what kind of thing it is, not which one. */
const GENERIC =
  /^(?:outside|external|third|party|partners?|providers?|services?|systems?|apis?|checks?|suppliers?|vendors?|company|companies|gateways?|each|every|their|them|which|that|with|from|then|first|second|third|two|three|four|five)$/;
const tokens = (words: string): string[] =>
  words
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !GENERIC.test(w))
    .map((w) => w.replace(/s$/, ''));

/** Which component each stated response time belongs to: by name, then by order when the rest matches one to one. */
export function assignCalls(
  { nodes }: Pick<ArchitectureDoc, 'nodes'>,
  { calls }: OutsideCalls,
): (NodeSpec | null)[] {
  const free = new Set(nodes.filter(isOutside));
  const found = calls.map((): NodeSpec | null => null);
  const pairs = calls.flatMap((call, i) => {
    const said = new Set(tokens(call.words));
    return [...free].map((node) => ({
      i,
      node,
      score: new Set(tokens(`${node.label} ${node.id}`).filter((w) => said.has(w))).size,
    }));
  });
  for (const { i, node, score } of pairs.sort((a, b) => b.score - a.score)) {
    if (score === 0 || found[i] || !free.has(node)) continue;
    found[i] = node;
    free.delete(node);
  }
  const rest = found.flatMap((node, i) => (node ? [] : [i]));
  if (rest.length === free.size) [...free].forEach((node, n) => (found[rest[n]!] = node));
  return found;
}

const roleOf = (doc: ArchitectureDoc, { variants }: Variants) => {
  const byId = new Map(variants.map((v) => [v.id, v]));
  const nodes = new Map(doc.nodes.map((n) => [n.id, { node: n, variant: byId.get(n.variant) }]));
  return (id: string) => nodes.get(id);
};

/**
 * Where the files of a load reach a component that writes their records one by one: the connections into it. A loader
 * that only tells a warehouse to fetch the files handles files, so it is not one of them.
 */
function recordReaders(
  doc: ArchitectureDoc,
  catalog: Variants,
  /** The text says what one record costs, so whoever takes the files works on their records. */
  worked: boolean,
): number[] {
  const at = roleOf(doc, catalog);
  const readers = new Set<number>();
  const seen = new Set<number>();
  const follow = doc.edges.flatMap((e, i) => (e.batchUnit === 'file' ? [i] : []));
  for (let next = follow.pop(); next !== undefined; next = follow.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    const { target } = doc.edges[next]!;
    const role = at(target)?.variant?.role;
    const out = doc.edges.flatMap((e, i) => (e.source === target ? [i] : []));
    if (role === 'compute') {
      const writes = out.some((i) => {
        const { carries, target: store } = doc.edges[i]!;
        const kept = at(store)?.variant;
        return (
          carries !== 'reads' &&
          kept?.role === 'store' &&
          kept.family !== 'objectStorage' &&
          kept.archetype !== 'batch.window'
        );
      });
      if (writes || worked) readers.add(next);
    } else if (role === 'buffer' || role === 'fanout' || role === 'store') {
      follow.push(...out.filter((i) => doc.edges[i]!.mode === 'async'));
    }
  }
  return [...readers];
}

/** What `withTrafficShares` gives a path for failed work. */
const FAILED_SHARE = 0.001;

/** What works off a load; without one, the only component that takes its work from a queue or stream. */
function itemWorkers(
  doc: ArchitectureDoc,
  catalog: Variants,
  words: readonly string[] = [],
): Set<string> {
  const at = roleOf(doc, catalog);
  const fed = (from: (id: string) => boolean) =>
    new Set(
      doc.edges
        .filter((e) => from(e.source) && at(e.target)?.variant?.role === 'compute')
        .map((e) => e.target),
    );
  const loaded = new Set<string>();
  const follow = doc.nodes.filter((n) => n.variant === 'source.batch').map((n) => n.id);
  const seen = new Set<string>();
  for (let next = follow.pop(); next !== undefined; next = follow.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    if (at(next)?.variant?.role === 'compute') loaded.add(next);
    else follow.push(...doc.edges.filter((e) => e.source === next).map((e) => e.target));
  }
  if (loaded.size > 0) return loaded;
  // A queue that only gets what failed has a worker that does the same work again, never a second kind of work.
  const onlyFailed = (id: string) => {
    const into = doc.edges.filter((e) => e.target === id);
    return into.length > 0 && into.every((e) => (e.share?.write ?? 1) <= FAILED_SHARE);
  };
  const workers = fed((id) => at(id)?.variant?.role === 'buffer' && !onlyFailed(id));
  if (workers.size === 1) return workers;
  const names = (id: string) => tokens(`${at(id)?.node.label ?? ''} ${id}`);
  for (const near of words) {
    const about = new Set(tokens(near));
    const named = [...workers].filter((id) => names(id).some((w) => about.has(w)));
    // `one scores each scan for fraud, which takes 40 ms`: a word that several workers share names none of them.
    const only = named.filter((id) =>
      names(id).some((w) => about.has(w) && !named.some((o) => o !== id && names(o).includes(w))),
    );
    if (only.length === 1) return new Set(only);
  }
  return new Set();
}

/** The setting that carries the work of one item. */
function workSettings(node: NodeSpec, ms: number): Record<string, number> {
  if (!('durationMs' in node.config)) return { cpuMsPerRequest: ms };
  // A function is timed per call, and takes a batch of messages in each.
  const batch = Number(node.config['batchSize'] ?? 1);
  return { durationMs: Math.max(1, ms * batch) };
}

/** The one table that keeps the work in parts by a key. With several, the text does not say which has the busy item. */
function keyed(doc: ArchitectureDoc): NodeSpec | undefined {
  const tables = doc.nodes.filter(
    (n) =>
      'hotKeyShare' in n.config &&
      doc.edges.some((e) => e.target === n.id && e.carries !== 'reads'),
  );
  return tables.length === 1 ? tables[0] : undefined;
}

/** Puts the figures on the components they describe. */
export function withFigures<G extends Graph>(
  graph: G,
  figures: Figures | undefined,
  catalog: Variants,
): G {
  const { batch } = graph.doc.workload;
  if (!figures && !batch?.recordsPerFile) return graph;
  const inputOrigins = { ...graph.inputOrigins };
  const nodes = graph.doc.nodes.map((n) => ({ ...n, config: { ...n.config } }));
  const edges = graph.doc.edges.map((e) => ({ ...e }));
  const doc: ArchitectureDoc = { ...graph.doc, nodes, edges };
  const said = (...path: (string | number)[]) => (inputOrigins[toPointer(path)] = 'draft');

  if (figures) {
    const { calls, sequential } = figures.outside;
    const timed = new Set<string>();
    assignCalls(doc, figures.outside).forEach((node, i) => {
      if (!node) return;
      node.config['ioOverheadMs'] = calls[i]!.ms;
      said('nodes', nodes.indexOf(node), 'config', 'ioOverheadMs');
      timed.add(node.id);
    });
    if (sequential) {
      nodes.forEach((node, i) => {
        const asks = edges.filter(
          (e) => e.source === node.id && e.mode === 'sync' && timed.has(e.target),
        );
        if (asks.length < 2) return;
        node.policies = { ...node.policies, syncCalls: 'sequential' };
        said('nodes', i, 'policies', 'syncCalls');
      });
    }
    const busy = figures.hotKeyShare === undefined ? undefined : keyed(doc);
    if (busy) {
      busy.config['hotKeyShare'] = figures.hotKeyShare;
      said('nodes', nodes.indexOf(busy), 'config', 'hotKeyShare');
    }
    openFiles(doc, figures.filesOpened, inputOrigins);
    // A feature nobody asked for would only keep a gateway that costs more than the rest of the design.
    if (figures.plainGateway)
      for (const node of nodes)
        if (node.type === 'apiGateway')
          for (const feature of ['apiKeys', 'usagePlans', 'requestValidation'])
            if (node.config[feature] === true) node.config[feature] = false;
    if (figures.itemWorkMs !== undefined) {
      const workers = itemWorkers(doc, catalog, figures.itemWorkWords);
      nodes.forEach((node, i) => {
        if (!workers.has(node.id)) return;
        const settings = workSettings(node, figures.itemWorkMs!);
        Object.assign(node.config, settings);
        for (const key of Object.keys(settings)) said('nodes', i, 'config', key);
      });
    }
  }

  if (batch?.recordsPerFile) {
    const origin = inputOrigins['/workload/batch/recordsPerFile'] ?? 'draft';
    for (const index of recordReaders(doc, catalog, figures?.itemWorkMs !== undefined)) {
      const entry = edges[index]!;
      if (entry.callsPerRequest !== undefined) continue;
      entry.callsPerRequest = batch.recordsPerFile;
      inputOrigins[toPointer(['edges', index, 'callsPerRequest'])] = origin;
      edges.forEach((e, i) => {
        // What it keeps in files of its own stays as many files as came in.
        if (e.source !== entry.target || e.carries === 'reads' || e.itemsPerFile !== undefined)
          return;
        if (nodes.find((n) => n.id === e.target)?.type !== 'objectStorage') return;
        e.itemsPerFile = batch.recordsPerFile;
        inputOrigins[toPointer(['edges', i, 'itemsPerFile'])] = origin;
      });
    }
  }
  return { ...graph, doc, inputOrigins };
}

/**
 * Users with one way to the files and another to the rest. Without a share their reads are divided evenly between the
 * two, whatever the text says about them (A§8.4).
 */
function openFiles(
  { nodes, edges }: ArchitectureDoc,
  opened: Figures['filesOpened'],
  inputOrigins: InputOrigins,
): void {
  if (!opened) return;
  for (const { id, type, standsFor } of nodes) {
    if (type !== 'client' || standsFor !== undefined) continue;
    const ways = edges.filter(
      (e) => e.source === id && e.mode === 'sync' && e.carries !== 'writes' && !e.share,
    );
    const files = ways.filter((e) => e.payloadKB !== undefined);
    const rest = ways.filter((e) => e.payloadKB === undefined);
    if (files.length === 0 || rest.length === 0) continue;
    for (const [group, share] of [
      [files, opened.value],
      [rest, 1 - opened.value],
    ] as const)
      for (const edge of group) {
        edge.share = { read: Number((share / group.length).toPrecision(6)) };
        inputOrigins[toPointer(['edges', edges.indexOf(edge), 'share', 'read'])] = opened.stated
          ? 'draft'
          : 'assumed';
      }
  }
}

/** Whether the load of the requirement enters the design anywhere. */
export const loadEnters = ({ nodes, edges, workload }: ArchitectureDoc): boolean =>
  workload.batch === undefined ||
  nodes.some((n) => n.variant === 'source.batch' && edges.some((e) => e.source === n.id));

/** Outside services somebody waits for, which the design calls where nobody does. */
export function notWaitedFor(doc: ArchitectureDoc, outside: OutsideCalls): NodeSpec[] {
  if (!outside.awaited) return [];
  const reached = waited(doc);
  return assignCalls(doc, outside).filter(
    (n, i): n is NodeSpec => n !== null && !outside.calls[i]?.ignored && !reached.has(n.id),
  );
}
/** Everything users wait for. */
function waited({ nodes, edges }: ArchitectureDoc): ReadonlySet<string> {
  const reached = new Set(nodes.filter((n) => n.type === 'client').map((n) => n.id));
  for (const id of reached)
    for (const e of edges) if (e.source === id && e.mode === 'sync') reached.add(e.target);
  return reached;
}
/** Outside services nobody waits for, which the design calls while users wait. */
export function waitedInVain(doc: ArchitectureDoc, outside: OutsideCalls): NodeSpec[] {
  const reached = waited(doc);
  return assignCalls(doc, outside).filter(
    (n, i): n is NodeSpec => n !== null && !!outside.calls[i]?.ignored && reached.has(n.id),
  );
}

/** The figures of the text that nothing in this design stands for, in the user's words. */
export function unusedFigures(
  text: string,
  { spans }: Pick<G0Report, 'spans'>,
  doc: ArchitectureDoc,
  figures: Figures,
  catalog: Variants,
): string[] {
  const { calls } = figures.outside;
  const owners = assignCalls(doc, figures.outside);
  const unplaced = calls
    .filter((c, i) => owners[i]?.config['ioOverheadMs'] !== c.ms)
    .map((c) => c.span[0]);
  const noTable = !doc.nodes.some((n) => n.config['hotKeyShare'] === figures.hotKeyShare);
  const noWorker = itemWorkers(doc, catalog, figures.itemWorkWords).size === 0;
  const noLoad = !loadEnters(doc);
  const named = spans.flatMap(({ span, binding }) => {
    if (!binding) return [];
    const lost =
      'rejected' in binding
        ? binding.rejected === NO_INPUT
        : (binding.field === 'providerLatencyMs' && unplaced.includes(span[0])) ||
          (binding.field === 'itemWorkMs' && noWorker) ||
          (binding.field === 'hotKeyShare' && noTable) ||
          (binding.field === 'batchRecords' && noLoad);
    return lost ? [text.slice(...span)] : [];
  });
  return [...new Set([...named, ...unreadFigures(text)])];
}

/** What the model is told about services the text gives a time for. It never sees the time. */
export function outsideWords({ calls, sequential, awaited }: OutsideCalls): string[] {
  const names = [...new Set(calls.map((c) => c.words.replace(/^(?:an?|the)\s/i, '')))].filter(
    (w) => w !== '',
  );
  if (names.length === 0) return [];
  return [
    `a component of its own for each of these outside services, labelled with the same words: ${names.map((n) => `“${n}”`).join(', ')}`,
    ...(sequential ? ['the same service calls these outside services one after another'] : []),
    ...(awaited && calls.every((c) => !c.ignored)
      ? [
          'the user waits for their answers, so they are called with sync connections on the request path, never behind a queue',
        ]
      : []),
    ...calls
      .filter((c) => c.ignored && c.words !== '')
      .map(
        (c) =>
          `nobody waits for “${c.words}”: a service hands that work to a queue, and a worker behind the queue makes the call`,
      ),
  ];
}
