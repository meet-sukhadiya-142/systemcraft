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
} from '@systemcraft/domain';

// AIA-10 (module 11 §2.9): how much of a service's traffic takes a side path, such as payment or search. Without a
// share the engine sends every matching request down every connection (A§8.4), so a draft would pay for a payment on
// every write. The values are the team's PROPOSED estimates, not published figures: docs/implementation/
// TRAFFIC-SHARES-PROPOSAL.md says how each was reached. They are applied to AI drafts only, always marked "assumed",
// and the user can change them.

export type SidePathKind = 'order' | 'outside' | 'approval' | 'search' | 'upload';
type DomainId = RequirementSpec['domain'];

/** What the screens say about each side path. */
export const SIDE_PATHS: Readonly<Record<SidePathKind, { label: string; reason: string }>> = {
  order: {
    label: 'Orders and payments',
    reason: 'Most changes are carts, profiles and similar. Only some of them become an order.',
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
};

type Shares = Readonly<Partial<Record<SidePathKind, number>>>;
const SHOP: Shares = { order: 0.15, search: 0.2, approval: 0.01, upload: 0.01 };
const BOOKING: Shares = { order: 0.05, outside: 0.05, search: 0.3, approval: 0.01, upload: 0.05 };
/** A missing side path keeps all its traffic: in a flash sale every write is an order (reference design B.3). */
const BY_DOMAIN: Readonly<Record<DomainId, Shares>> = {
  marketplace: SHOP,
  generic: SHOP,
  flash_sale: { search: 0.1 },
  saas: { search: 0.1, upload: 0.01 },
  data_pipeline: {},
};

/** A side path only counts when the requirement asks for it: a queue or bucket may be there for something else. */
const NEEDS: Readonly<Partial<Record<SidePathKind, CapabilityId>>> = {
  order: 'payments.checkout',
  outside: 'integration.third_party',
  approval: 'workflow.approvals',
  upload: 'media.storage',
};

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

/**
 * The first connection of every side path, read from the components alone, never from labels or what the model says.
 * It follows customers' requests from the clients through the services that answer them; a connection that leaves this
 * route for a payment, an approval, search or an upload is a side path. Everything behind it already gets only
 * its traffic, so a share is set once. The change feed of a store on the route is followed too: it carries every write.
 */
export function sidePaths(
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>,
): Map<string, SidePathKind> {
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
  return found;
}

/** The proposed shares on a draft's side paths, marked as assumed. A share the draft already has is kept. */
export function withTrafficShares<T extends { doc: ArchitectureDoc; inputOrigins: InputOrigins }>(
  draft: T,
  system: SystemKind,
): T {
  const shares = sharesFor(system);
  const paths = sidePaths(draft.doc);
  const inputOrigins = { ...draft.inputOrigins };
  const edges = draft.doc.edges.map((edge, index) => {
    const kind = paths.get(edge.id);
    const value = kind && shares[kind];
    const needed = kind && NEEDS[kind];
    if (kind === undefined || value === undefined || edge.share !== undefined) return edge;
    if (needed !== undefined && !system.capabilities.includes(needed)) return edge;
    const cls = kind === 'search' ? 'read' : 'write';
    inputOrigins[toPointer(['edges', index, 'share', cls])] = 'assumed';
    return { ...edge, share: { [cls]: value } };
  });
  return { ...draft, doc: { ...draft.doc, edges }, inputOrigins };
}
