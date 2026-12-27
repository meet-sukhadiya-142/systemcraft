import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { addEdges, exposed, nodeOf, refuse, type Rewrite, without } from './edit.js';

// A§10.8 `remove_optional`: a part that only speeds requests up is taken off their route, and its callers reach what
// was behind it. Only a CDN and a cache are such parts: the figures show all they do. A firewall, DNS or a load balancer
// protects or connects the system in ways no figure shows, so those are for a person to remove. The one exception is a
// firewall the model drew for a requirement that gives no reason for one: the caller says so with `unasked`.

/** What may face the internet once a CDN no longer stands in front of it. */
const ENTRANCE = new Set(['waf', 'apiGateway', 'loadBalancer']);

type Carries = EdgeSpec['carries'];
const reads = (c: Carries): boolean => c !== 'writes';
const writes = (c: Carries): boolean => c !== 'reads';
const carrying = (r: boolean, w: boolean): Carries | null =>
  r && w ? 'both' : r ? 'reads' : w ? 'writes' : null;

/** A connection whose traffic was changed by hand cannot be joined to another one without guessing. */
const isPlain = (e: EdgeSpec): boolean =>
  e.mode === 'sync' && e.share === undefined && e.classMap === undefined;

/** Joins `edge` to a connection between the same two components, or adds it. */
function join(edges: readonly EdgeSpec[], edge: Omit<EdgeSpec, 'id'>): EdgeSpec[] {
  const at = edges.findIndex(
    (e) => e.source === edge.source && e.target === edge.target && e.mode === 'sync',
  );
  const known = edges[at];
  if (!known) return addEdges(edges, [edge]);
  const carries =
    carrying(
      reads(known.carries) || reads(edge.carries),
      writes(known.carries) || writes(edge.carries),
    ) ?? known.carries;
  return edges.map((e, i) => (i === at ? { ...e, carries } : e));
}

export const removeOptional: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  const firewall = node?.type === 'waf' && move.params['unasked'] === true;
  if (!node || (node.type !== 'cdn' && node.type !== 'cache' && !firewall))
    return refuse(move, 'Only a CDN or a cache can be left out');
  const into = doc.edges.filter((e) => e.target === node.id);
  const out = doc.edges.filter((e) => e.source === node.id);
  const typeOf = (id: string) => nodeOf(doc, id)?.type ?? '';
  if (into.length === 0 || out.length === 0 || ![...into, ...out].every(isPlain))
    return refuse(move, 'The route through it is unclear');
  /** Users reach it directly, so what is behind it faces the internet once it is gone. */
  const atFront =
    node.type === 'cdn' || into.some((e) => ['client', 'dns'].includes(typeOf(e.source)));
  if (node.type !== 'cache' && atFront && !out.every((e) => ENTRANCE.has(typeOf(e.target))))
    return refuse(move, 'What is behind it must not face the internet itself');
  if (
    node.type === 'cache' &&
    (out.length !== 1 || !['rdbms', 'nosql'].includes(typeOf(out[0]!.target)))
  )
    return refuse(move, 'The cache does not stand in front of one database');

  let edges = doc.edges.filter((e) => e.source !== node.id && e.target !== node.id);
  for (const from of into)
    for (const to of out) {
      // A cache passes on only the reads it misses; what its callers sent it is what the database now gets.
      const carries =
        node.type === 'cache'
          ? from.carries === 'auto'
            ? 'reads'
            : from.carries
          : carrying(
              reads(from.carries) && reads(to.carries),
              writes(from.carries) && writes(to.carries),
            );
      if (carries === null) continue;
      // The files that left by the CDN leave by the next connection now, as large as they were.
      const payloadKB = node.type !== 'cache' ? (from.payloadKB ?? to.payloadKB) : to.payloadKB;
      const known = edges.find((e) => e.source === from.source && e.target === to.target);
      if (known && known.payloadKB !== payloadKB)
        return refuse(move, 'Files and pages of different sizes would share one connection');
      const size = payloadKB === undefined ? {} : { payloadKB };
      edges = join(edges, {
        ...to,
        ...size,
        source: from.source,
        target: to.target,
        carries,
      });
    }
  const next: ArchitectureDoc = { ...without(doc, node.id), edges };
  if (node.type === 'cache' || !atFront) return next;
  const front = new Set(out.map((e) => e.target));
  return { ...next, nodes: next.nodes.map((n) => (front.has(n.id) ? exposed(n) : n)) };
};
