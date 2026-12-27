import {
  type ArchitectureDoc,
  type CapabilityId,
  type EdgeSpec,
  type InputOrigins,
  type NodeSpec,
  type RequirementSpec,
  sendsEmail,
  standInOf,
  toPointer,
  type TrafficUse,
} from '@systemcraft/domain';

// AIA-10 (module 11 §2.9): how much of a service's traffic takes a side path, such as payment or search. Without a
// share the engine sends every matching request down every connection (A§8.4), so a draft would pay for a payment on
// every write. The values are the team's PROPOSED estimates, not published figures: docs/implementation/
// TRAFFIC-SHARES-PROPOSAL.md says how each was reached. They are applied to AI drafts only, always marked "assumed",
// and the user can change them.

export type SidePathKind = 'order' | 'outside' | 'approval' | 'search' | 'upload' | 'usage';
type DomainId = RequirementSpec['domain'];

/** What the screens say about each side path. */
export const SIDE_PATHS: Readonly<Record<SidePathKind, { label: string; reason: string }>> = {
  order: {
    label: 'Orders and payments',
    reason:
      'Most changes are carts, profiles, settings and similar. Only some of them lead to a payment.',
  },
  outside: {
    label: 'Calls to outside services',
    reason: 'An outside provider hears about a booking, not about every change.',
  },
  approval: {
    label: 'Admin approvals',
    reason: 'Few changes need a person to approve them.',
  },
  search: {
    label: 'Search',
    reason: 'Some visitors search. The others browse or follow links.',
  },
  upload: {
    label: 'File uploads',
    reason: 'Few changes upload a file.',
  },
  usage: {
    label: 'Usage metering',
    reason: 'A record of every request, reads included.',
  },
};

type Shares = Readonly<Partial<Record<SidePathKind, number>>>;
const SHOP: Shares = { order: 0.15, search: 0.2, approval: 0.01, upload: 0.01 };
const BOOKING: Shares = { order: 0.05, outside: 0.05, search: 0.3, approval: 0.01, upload: 0.05 };
/** A missing side path keeps all its traffic: in a flash sale every write is an order (reference design B.3). */
const BY_DOMAIN: Readonly<Record<DomainId, Shares>> = {
  marketplace: SHOP,
  generic: SHOP,
  flash_sale: { order: 1, search: 0.1 },
  // Payments are subscription changes here; renewals come from a schedule.
  saas: { order: 0.01, search: 0.1, upload: 0.01 },
  data_pipeline: {},
};
/** Messages about some of the changes, in every kind of system. Proposed, marked as assumed (row 11). */
const NOTICE = 0.05;
/** Work that failed for good, and a side path the model calls "some of the changes" that the table does not know. */
const FAILED = 0.001;
const SOME = 0.05;

/** Small records, such as log lines, that a worker collects into one file. A proposed value, marked as assumed. */
export const ITEMS_PER_FILE = 100;

/** What a record of a request holds: who called what and when, never the request itself. Proposed, marked as assumed. */
export const RECORD_KB = 1;

/** What the model says each connection is for, by the connection's ID. */
export type TrafficUses = Readonly<Record<string, TrafficUse>>;

/** A side path only counts when the requirement asks for it: a queue or bucket may be there for something else. */
const NEEDS: Readonly<Partial<Record<SidePathKind, CapabilityId>>> = {
  order: 'payments.checkout',
  outside: 'integration.third_party',
  approval: 'workflow.approvals',
  upload: 'media.storage',
};

/** What the requirement itself says about side paths, and what each connection is for in the model's words. */
export interface SaidShares {
  shares: readonly { value: number; of: 'requests' | 'writes'; words: string }[];
  purposes: Readonly<Record<string, string>>;
  /** Messages are what the system is for, or go out for everything: their path keeps all its work. */
  messagesAreTheWork?: boolean;
}
const COMMON = new Set(
  'about that this than then them they from with their every each request requests transaction transactions traffic user users visitor visitors visit visits customer customers percent service services queue queues worker workers database store system event events data send sends sent need needs goes gets into'.split(
    ' ',
  ),
);
/** The telling words of a phrase, cut so that `flagged` and `flags` are the same. */
const stems = (text: string): Set<string> =>
  new Set(
    (text.toLowerCase().match(/[a-z]{4,}/g) ?? [])
      .filter((w) => !COMMON.has(w))
      .map((w) => w.slice(0, 5).replace(/(?:s|e|i)$/, '')),
  );

export interface SystemKind {
  domain: DomainId;
  capabilities: readonly CapabilityId[];
}

/** A marketplace that reserves what outside suppliers offer is a booking system; in doubt it is a shop, which costs more. */
const sharesFor = ({ domain, capabilities }: SystemKind): Shares =>
  domain === 'marketplace' &&
  capabilities.includes('inventory.reservation') &&
  capabilities.includes('integration.third_party')
    ? BOOKING
    : BY_DOMAIN[domain];

/** Whether the requirement asks for this side path. In a SaaS without a checkout, payments are for its subscriptions. */
const isNeeded = (kind: SidePathKind, { domain, capabilities }: SystemKind): boolean => {
  if (domain === 'saas' && kind === 'order')
    return (
      capabilities.includes('billing.subscriptions') && !capabilities.includes('payments.checkout')
    );
  const needed = NEEDS[kind];
  return needed === undefined || capabilities.includes(needed);
};

/** What a component is for its callers: a stand-in is what it stands for. */
const familyOf = (node: NodeSpec | undefined): string =>
  node === undefined
    ? ''
    : (standInOf(node)?.family ??
      (sendsEmail(node) ? 'email' : (node.variant.split('.')[0] ?? node.variant)));
const ENTRANCE = new Set(['client', 'dns', 'cdn', 'waf', 'apiGateway', 'realtime', 'loadBalancer']);
const SERVICE = new Set(['compute', 'serverless', 'worker', 'streamProcessor']);
const FAN_OUT = new Set(['pubsub']);
const BUFFER = new Set(['queue', 'stream']);
const STORE = new Set(['rdbms', 'nosql', 'warehouse', 'search', 'objectStorage', 'cache']);
const carriesReads = ({ carries }: EdgeSpec): boolean => carries !== 'writes';
const carriesWrites = ({ carries }: EdgeSpec): boolean => carries !== 'reads';
/** Each read and each write becomes one event, which is how a service records its requests. */
const EVERY_REQUEST = { read: { write: 1 }, write: { write: 1 } };
/** Each read and each write looks something up once, such as what is left of a quota. */
const CHECK = { read: { read: 1 }, write: { read: 1 } };
const recordsReads = ({ mode, carries, classMap }: EdgeSpec): boolean =>
  mode === 'async' && carries !== 'writes' && (classMap?.read?.write ?? 0) > 0;

/**
 * The first connection of every side path, read from the components alone, never from labels or what the model says.
 * It follows customers' requests from the clients through the services that answer them; a connection that leaves this
 * route for a payment, an approval, search or an upload is a side path. Everything behind it already gets only
 * its traffic, so a share is set once. The change feed of a store on the route is followed too: it carries every write.
 */
export const sidePaths = (
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>,
): Map<string, SidePathKind> => trace(doc).found;

/** The side paths, and the customers' route they leave. */
function trace(doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>): {
  found: Map<string, SidePathKind>;
  route: ReadonlySet<string>;
} {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const family = (id: string): string => familyOf(nodes.get(id));
  const outOf = (id: string): EdgeSpec[] => doc.edges.filter((e) => e.source === id);
  const route = new Set(doc.nodes.filter((n) => familyOf(n) === 'client').map((n) => n.id));
  const found = new Map<string, SidePathKind>();

  /** Whether writes sent to this component end at one of these, without returning to the customers' route. */
  const leadsTo = (start: string, ends: (id: string) => boolean): boolean => {
    const seen = new Set([start]);
    for (const id of seen) {
      if (ends(id)) return true;
      for (const e of outOf(id)) if (carriesWrites(e) && !route.has(e.target)) seen.add(e.target);
    }
    return false;
  };
  const orderEnd = (id: string) => nodes.get(id)?.standsFor === 'payment' || family(id) === 'email';
  const outsideEnd = (id: string) => family(id) === 'external';
  /** A workflow that calls an outside service is an order in several steps, not an approval. */
  const sagaEnd = (id: string) => orderEnd(id) || family(id) === 'external';

  const kindOf = (edge: EdgeSpec): SidePathKind | null => {
    const target = family(edge.target);
    if (target === 'search') return carriesReads(edge) ? 'search' : null;
    if (target === 'objectStorage') {
      // A CDN passes files out of a bucket; it only receives uploads when the connection says so.
      const fromCdn = family(edge.source) === 'cdn';
      return edge.carries === 'writes' || (carriesWrites(edge) && !fromCdn) ? 'upload' : null;
    }
    // A database keeps every write; only what leaves it can be a side path.
    if (!carriesWrites(edge) || route.has(edge.target) || STORE.has(target)) return null;
    if (target === 'workflow') return leadsTo(edge.target, sagaEnd) ? 'order' : 'approval';
    const [kind, end] = leadsTo(edge.target, orderEnd)
      ? (['order', orderEnd] as const)
      : (['outside', outsideEnd] as const);
    if (!leadsTo(edge.target, end)) return null;
    // An event with other work behind it is not a side path: the connections after that point are.
    const event = FAN_OUT.has(target) || passesOn(edge.source);
    return event && hasOtherWork(edge.target, end) ? null : kind;
  };
  /** Stores, topics and queues pass events on; which of them are orders shows only behind them. */
  const passesOn = (id: string): boolean =>
    [STORE, FAN_OUT, BUFFER].some((families) => families.has(family(id)));
  /** Whether what handles these events also does something else. Its own record in a database is not something else. */
  const hasOtherWork = (
    id: string,
    end: (id: string) => boolean,
    seen: ReadonlySet<string> = new Set(),
  ): boolean => {
    if (seen.has(id)) return false;
    const next = new Set([...seen, id]);
    return outOf(id).some((e) => {
      if (!carriesWrites(e) || route.has(e.target)) return false;
      if (leadsTo(e.target, end)) return passesOn(id) && hasOtherWork(e.target, end, next);
      const target = family(e.target);
      return target === 'search' || !STORE.has(target);
    });
  };
  /** Requests go on to a component that answers them; work done on the side does not. */
  const goesOn = (edge: EdgeSpec): boolean => {
    const target = family(edge.target);
    if (ENTRANCE.has(target)) return true;
    if (passesOn(edge.source)) return kindOf(edge) === null;
    const fromService = SERVICE.has(family(edge.source));
    if (SERVICE.has(target)) return !fromService || (edge.mode === 'sync' && carriesReads(edge));
    const feeds = STORE.has(target) && carriesWrites(edge) && outOf(edge.target).length > 0;
    return (FAN_OUT.has(target) || feeds) && kindOf(edge) === null;
  };

  // The set grows while it is walked, so every component on the route is visited once.
  for (const id of route) {
    const out = outOf(id);
    for (const edge of out) if (goesOn(edge)) route.add(edge.target);
    const kinds = new Map(out.map((edge) => [edge, kindOf(edge)]));
    for (const [edge, kind] of kinds) {
      if (kind === null) continue;
      const carried = kind === 'search' ? carriesReads : carriesWrites;
      // A store keeps every write itself, so nothing has to go down its feed.
      const otherWay =
        STORE.has(family(id)) || out.some((e) => e !== edge && carried(e) && kinds.get(e) === null);
      const ends = orderEnd(edge.target) || outsideEnd(edge.target);
      if (ends || otherWay) found.set(edge.id, kind);
      // The only way for the requests is the main road, whatever lies at its end.
      else if (!STORE.has(family(edge.target))) route.add(edge.target);
    }
  }
  // Metering is marked last: it never decides which way the customers' requests go. Without a share it would count as
  // one of the ways a read can take, and miss the reads that take another (A§8.4).
  for (const edge of doc.edges) {
    const target = family(edge.target);
    const events = BUFFER.has(target) || FAN_OUT.has(target);
    const recorded = route.has(edge.source) && SERVICE.has(family(edge.source)) && events;
    if (recorded && recordsReads(edge) && !found.has(edge.id)) found.set(edge.id, 'usage');
  }
  return { found, route };
}

/** Everything that work sent down a connection reaches, without the customers' route. */
function behind(
  { edges }: Pick<ArchitectureDoc, 'edges'>,
  first: EdgeSpec,
  route: ReadonlySet<string>,
): Set<string> {
  const seen = new Set([first.target]);
  for (const id of seen)
    for (const e of edges)
      if (e.source === id && carriesWrites(e) && !route.has(e.target)) seen.add(e.target);
  return seen;
}

/**
 * The proposed shares on a draft's side paths, marked as assumed. A share the draft already has is kept.
 *
 * Code finds the paths it can tell from the components. A recovery queue and a queue for the next step look the same
 * there, so for those the model says what the connection is for (`uses`). It never gives a figure, and it is believed
 * only where a wrong word cannot hide load: never on a database, on the only way the work has, or on a path whose
 * work was already reduced. An outside service that every request asks gets every request: without a share, the reads
 * would be divided between it and the caller's other connections (A§8.4). A payment is never one of those.
 *
 * A name is never needed for that: a service that waits for what it reads from an outside service sends every read
 * there unless the model says that only some need it, and one payment goes to one of several payment providers.
 */
export function withTrafficShares<T extends { doc: ArchitectureDoc; inputOrigins: InputOrigins }>(
  draft: T,
  system: SystemKind,
  uses: TrafficUses = {},
  said: SaidShares = { shares: [], purposes: {} },
): T {
  const { doc } = draft;
  const shares = sharesFor(system);
  const { found, route } = trace(doc);
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const family = (id: string): string => familyOf(nodes.get(id));
  const reachesPayment = (edge: EdgeSpec): boolean =>
    [...behind(doc, edge, route)].some((id) => nodes.get(id)?.standsFor === 'payment');
  /** The caller's work also goes somewhere in full, so what this connection leaves out is still done. */
  const hasMainWay = (edge: EdgeSpec): boolean =>
    STORE.has(family(edge.source)) ||
    doc.edges.some(
      (e) => e !== edge && e.source === edge.source && carriesWrites(e) && uses[e.id] === undefined,
    );

  const isEvent = ({ mode, target }: EdgeSpec): boolean =>
    mode === 'async' && (BUFFER.has(family(target)) || FAN_OUT.has(family(target)));

  /**
   * A percentage of the requirement goes to the connection whose words are about the same thing: what it is for, what it
   * reaches, and what follows. One that fits none stays unused, and the draft says so.
   */
  const stated = new Map<string, number>();
  const { readShare } = doc.workload;
  for (const { value, of, words } of said.shares) {
    const about = stems(words);
    const scored = doc.edges.flatMap((edge) => {
      const search = found.get(edge.id) === 'search';
      const side =
        (found.has(edge.id) && found.get(edge.id) !== 'usage') || uses[edge.id] === 'some';
      const event = isEvent(edge) && uses[edge.id] === undefined && hasMainWay(edge);
      if (!(side || event) || !(search ? carriesReads(edge) : carriesWrites(edge))) return [];
      const text = [
        said.purposes[edge.id] ?? '',
        ...[...behind(doc, edge, route)].map((id) => nodes.get(id)?.label ?? ''),
      ].join(' ');
      const score = [...stems(text)].filter((w) => about.has(w)).length;
      const base = of === 'writes' ? 1 : search ? readShare : 1 - readShare;
      return score > 0 && base > 0 ? [{ edge, score, share: Math.min(1, value / base) }] : [];
    });
    const best = Math.max(0, ...scored.map((s) => s.score));
    const chosen = scored.filter((s) => s.score === best);
    for (const { edge, share } of chosen)
      if (!chosen.some((o) => o.edge !== edge && behind(doc, o.edge, route).has(edge.source)))
        stated.set(edge.id, share);
  }
  const behindStated = (edge: EdgeSpec): boolean =>
    doc.edges.some((e) => stated.has(e.id) && behind(doc, e, route).has(edge.source));

  /** Where the messages of a system that is for sending them leave it: no part of the work, whatever the model says. */
  const delivers = (edge: EdgeSpec): boolean =>
    said.messagesAreTheWork === true &&
    [...behind(doc, edge, route)].some(
      (id) => family(id) === 'email' || nodes.get(id)?.standsFor === 'third_party',
    ) &&
    !reachesPayment(edge);
  const paid = doc.nodes.some((n) => n.standsFor === 'payment');
  /** The table's share, for a path the requirement asks for or the model names. */
  const known = (edge: EdgeSpec): number | undefined => {
    const own = stated.get(edge.id);
    if (own !== undefined) return own;
    if (behindStated(edge)) return undefined;
    const kind = found.get(edge.id);
    if (kind === undefined || kind === 'usage' || delivers(edge)) return undefined;
    const named = uses[edge.id] === 'some';
    // Without a checkout, an email that follows no payment is a message about the work, not an order.
    if (
      kind === 'order' &&
      !paid &&
      system.domain !== 'saas' &&
      !system.capabilities.includes('payments.checkout')
    ) {
      const all = said.messagesAreTheWork === true || uses[edge.id] === 'every_request';
      return all ? undefined : NOTICE;
    }
    if (!named && !isNeeded(kind, system)) return undefined;
    // In a SaaS only a payment is a subscription change; its emails are not.
    if (system.domain === 'saas' && kind === 'order' && !reachesPayment(edge)) return undefined;
    return shares[kind];
  };
  const reduced = new Set(doc.edges.filter((e) => known(e) !== undefined).map((e) => e.id));
  const named = doc.edges.filter(
    (e) =>
      uses[e.id] === 'some' &&
      !delivers(e) &&
      !reduced.has(e.id) &&
      carriesWrites(e) &&
      hasMainWay(e) &&
      (found.has(e.id) || !STORE.has(family(e.target))),
  );
  // Work that was reduced once stays as it is: a share of a share would leave almost nothing.
  const starts = [...doc.edges.filter((e) => reduced.has(e.id)), ...named];
  const some = new Set(
    named
      .filter((e) => !starts.some((s) => s !== e && behind(doc, s, route).has(e.source)))
      .map((e) => e.id),
  );

  const shareOf = (edge: EdgeSpec): EdgeSpec['share'] => {
    if (uses[edge.id] === 'on_failure')
      return edge.mode === 'async' &&
        carriesWrites(edge) &&
        !STORE.has(family(edge.target)) &&
        hasMainWay(edge)
        ? { write: FAILED }
        : undefined;
    if (found.get(edge.id) === 'usage') return { read: 1, write: 1 };
    const value = known(edge) ?? (some.has(edge.id) ? SOME : undefined);
    if (value === undefined || value === 1) return undefined;
    return found.get(edge.id) === 'search' ? { read: value } : { write: value };
  };

  /** A connection drawn for reads alone stays one: every search asks an airline, a booking does not search. */
  const asksAll = (edge: EdgeSpec): boolean =>
    uses[edge.id] === 'every_request' &&
    edge.carries !== 'reads' &&
    edge.mode === 'sync' &&
    nodes.get(edge.target)?.standsFor === 'third_party' &&
    SERVICE.has(family(edge.source));

  /** Reads an outside service answers while the caller waits. Alone, a connection takes them all without a share. */
  const readsOutside = (edge: EdgeSpec): boolean =>
    edge.mode === 'sync' &&
    carriesReads(edge) &&
    nodes.get(edge.target)?.standsFor === 'third_party' &&
    SERVICE.has(family(edge.source)) &&
    doc.edges.some((e) => e !== edge && e.source === edge.source && carriesReads(e));
  /** How many payment providers the caller of this one chooses between. */
  const providers = (edge: EdgeSpec): number =>
    nodes.get(edge.target)?.standsFor === 'payment' && carriesWrites(edge)
      ? doc.edges.filter(
          (e) =>
            e.source === edge.source &&
            carriesWrites(e) &&
            nodes.get(e.target)?.standsFor === 'payment',
        ).length
      : 1;
  const withDefaults = (edge: EdgeSpec, share: EdgeSpec['share']): EdgeSpec['share'] => {
    const among = providers(edge);
    return {
      ...share,
      ...(readsOutside(edge) ? { read: uses[edge.id] === 'some' ? SOME : 1 } : {}),
      ...(among > 1 ? { write: (share?.write ?? 1) / among } : {}),
    };
  };

  const recordsAll = (edge: EdgeSpec): boolean =>
    uses[edge.id] === 'every_request' && isEvent(edge) && SERVICE.has(family(edge.source));
  /**
   * The connections that only carry records of requests: the one that sends them, when the work itself goes another way,
   * and what follows it as long as nothing else joins.
   */
  const recording = new Set(
    doc.edges
      .filter((e) => (recordsAll(e) || found.get(e.id) === 'usage') && hasMainWay(e))
      .map((e) => e.id),
  );
  for (const id of recording) {
    const at = doc.edges.find((e) => e.id === id)?.target ?? '';
    const alone = doc.edges.every(
      (e) => e.target !== at || !carriesWrites(e) || recording.has(e.id),
    );
    if (!alone || STORE.has(family(at))) continue;
    for (const e of doc.edges) if (e.source === at && carriesWrites(e)) recording.add(e.id);
  }
  /** Where the records end up. */
  const recorded = new Set(
    doc.edges
      .filter((e) => recording.has(e.id) && STORE.has(family(e.target)))
      .map((e) => e.target),
  );
  /**
   * A service that records a request in the store its own records reach would count it twice: it only checks there. A
   * connection drawn for writes alone keeps them: they are the work, in a store that also holds the records.
   */
  const countsAgain = (edge: EdgeSpec): boolean =>
    recorded.has(edge.target) &&
    !recording.has(edge.id) &&
    edge.mode === 'sync' &&
    carriesReads(edge) &&
    (edge.classMap?.read?.write ?? 0) > 0 &&
    doc.edges.some((e) => e.source === edge.source && recording.has(e.id));

  const inputOrigins = { ...draft.inputOrigins };
  const sized = (edge: EdgeSpec, index: number): EdgeSpec => {
    if (!recording.has(edge.id) || edge.payloadKB !== undefined) return edge;
    if (doc.workload.payloadKB <= RECORD_KB) return edge;
    inputOrigins[toPointer(['edges', index, 'payloadKB'])] = 'assumed';
    return { ...edge, payloadKB: RECORD_KB };
  };
  const shared = (edge: EdgeSpec, index: number): EdgeSpec => {
    if (edge.share !== undefined) return edge;
    if (countsAgain(edge)) {
      inputOrigins[toPointer(['edges', index, 'share', 'read'])] = 'assumed';
      return { ...edge, carries: 'both', classMap: CHECK, share: { read: 1 } };
    }
    const records = recordsAll(edge);
    const asked = asksAll(edge);
    const share = records || asked ? { read: 1, write: 1 } : withDefaults(edge, shareOf(edge));
    if (share === undefined || Object.keys(share).length === 0) return edge;
    for (const cls of Object.keys(share))
      inputOrigins[toPointer(['edges', index, 'share', cls])] = stated.has(edge.id)
        ? 'draft'
        : 'assumed';
    return {
      ...edge,
      ...(records || asked ? { carries: 'both' as const } : {}),
      ...(records ? { classMap: EVERY_REQUEST } : {}),
      share,
    };
  };
  const edges = doc.edges.map((edge, index) => sized(shared(edge, index), index));
  return { ...draft, doc: { ...doc, edges }, inputOrigins };
}
