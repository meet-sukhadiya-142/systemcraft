import type {
  ArchitectureDoc,
  InputOrigins,
  NodeSpec,
  TopologyProposal,
} from '@systemcraft/domain';
import { toPointer } from '@systemcraft/domain';
import { withScheduleShares } from './palette.js';

// AIA-10 (§2.9, errata 2026-12-27): kinds of users. The engine lets every client send the reads and writes of the
// workload in proportion to its share, so two kinds of users are not two halves of the traffic.

type Offered = { read: boolean; write: boolean };
const isUser = ({ type, variant }: { type: string; variant: string }): boolean =>
  type === 'client' && variant !== 'client.schedule' && !variant.startsWith('schedule');

/**
 * Users who only read beside users who only write, such as scanners and the customers who look parcels up. The workload
 * already says how much is read, so they are one client with a connection for each: every request stays where it was.
 */
export function joinedClients(proposal: TopologyProposal, offered: Offered): TopologyProposal {
  const carried = (id: string) => {
    const out = proposal.edges.filter((e) => e.source === id);
    return {
      read: out.some((e) => e.carries !== 'writes'),
      write: out.some((e) => e.carries !== 'reads'),
    };
  };
  const users = proposal.nodes.filter(isUser);
  const partial = users.filter((n) => {
    const has = carried(n.id);
    const some = has.read || has.write;
    return some && ((offered.read && !has.read) || (offered.write && !has.write));
  });
  if (partial.length === 0 || users.length < 2) return proposal;
  const covers = (nodes: typeof users) =>
    (!offered.read || nodes.some((n) => carried(n.id).read)) &&
    (!offered.write || nodes.some((n) => carried(n.id).write));
  // Alone they may still leave a kind of request without a way in; somebody who sends both has one.
  const group = covers(partial) ? partial : users;
  const [first] = group;
  if (!first || group.length < 2 || !covers(group)) return proposal;
  const joined = new Set(group.map((n) => n.id));
  const label = group.map((n) => n.label).join(' and ');
  const edges: TopologyProposal['edges'] = [];
  for (const raw of proposal.edges) {
    const edge = joined.has(raw.source) ? { ...raw, source: first.id } : raw;
    const same = edges.findIndex(
      (e) => e.source === edge.source && e.target === edge.target && e.mode === edge.mode,
    );
    const known = joined.has(raw.source) ? edges[same] : undefined;
    if (!known) edges.push(edge);
    else if (known.carries !== edge.carries) edges[same] = { ...known, carries: 'both' };
  }
  return {
    ...proposal,
    nodes: proposal.nodes
      .filter((n) => n.id === first.id || !joined.has(n.id))
      .map((n) => (n.id === first.id ? { ...n, label: label.slice(0, 60) } : n)),
    edges,
  };
}

/** People who work on the system, beside the many it is for. */
const STAFF =
  /\b(?:admins?|administrators?|staff|teachers?|instructors?|tutors?|wardens?|operators?|agents?|moderators?|officers?|support|merchants?|sellers?|vendors?|managers?|back.?office|partners?|authors?|editors?|employees?|clerks?|inspectors?|curators?|publishers?|hosts?)\b/i;
/** What they send together, of all requests. Proposed, marked as assumed (row 12). */
const STAFF_SHARE = 0.05;

const stems = (words: string): string[] =>
  (words.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.slice(0, 5));

/** Gives every kind of user its share: the one the text states, else a small assumed one for staff. */
export function withClientShares<G extends { doc: ArchitectureDoc; inputOrigins: InputOrigins }>(
  graph: G,
  stated: readonly { value: number; words: string }[] = [],
): G {
  const users = graph.doc.nodes.filter((n) => n.type === 'client' && n.standsFor !== 'schedule');
  if (users.length < 2 || users.some((n) => Number(n.config['share'] ?? 1) !== 1)) return graph;
  const share = new Map<string, number>();
  for (const { value, words } of stated) {
    const about = new Set(stems(words));
    const owners = users.filter((n) => stems(n.label).some((w) => about.has(w)));
    if (owners.length === 1 && owners[0]) share.set(owners[0].id, value);
  }
  const said = new Set(share.keys());
  const staff = users.filter((n) => !said.has(n.id) && STAFF.test(n.label));
  const others = (known: number) => users.length - known;
  if (staff.length > 0 && others(staff.length) > 0)
    for (const n of staff) share.set(n.id, STAFF_SHARE / staff.length);
  const given = [...share.values()].reduce((sum, v) => sum + v, 0);
  if (share.size === 0 || share.size === users.length || given >= 1) return graph;
  const rest = Number(((1 - given) / others(share.size)).toPrecision(6));
  const inputOrigins = { ...graph.inputOrigins };
  const nodes = graph.doc.nodes.map((n: NodeSpec, index): NodeSpec => {
    if (!users.includes(n)) return n;
    inputOrigins[toPointer(['nodes', index, 'config', 'share'])] =
      said.size > 0 && staff.length === 0 ? 'draft' : said.has(n.id) ? 'draft' : 'assumed';
    return { ...n, config: { ...n.config, share: share.get(n.id) ?? rest } };
  });
  // A schedule still runs once a minute beside them.
  return { ...graph, doc: withScheduleShares({ ...graph.doc, nodes }), inputOrigins };
}
