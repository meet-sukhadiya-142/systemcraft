import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, i1, node, run } from './helpers.js';

// A§8.4 (errata 2026-12-25): a store ends requests, but each write it takes is one event on every change feed or
// notification that leaves it. I1 sends 1,000 requests a second with 80% reads, so its store takes 200 writes a second.

const WRITES = 200;
const MONTH_SEC = 2_628_000;

type Carries = EdgeSpec['carries'];
/** I1 with a second store the app writes to, and a function fed by that store's changes. */
const withFeed = (store: string, carries: Carries = 'writes'): ArchitectureDoc => {
  const doc = i1();
  const add = (id: string, variant: string, config = {}) => {
    const { defaults } = bundles.catalog.variants.find((v) => v.id === variant)!;
    const node = {
      id,
      type: variant.split('.')[0],
      variant,
      label: id,
      config: { ...defaults, ...config },
    };
    doc.nodes.push(node as ArchitectureDoc['nodes'][number]);
  };
  const connect = (source: string, target: string, mode: EdgeSpec['mode'], c: Carries) =>
    doc.edges.push({ id: `${source}__${target}`, source, target, mode, carries: c });
  add('orders', store);
  add('relay', 'serverless.lambda');
  add('mail', 'pubsub.sns', { emailSubscribers: 1 });
  connect('app', 'orders', 'sync', 'writes');
  connect('orders', 'relay', 'async', carries);
  connect('relay', 'mail', 'async', 'writes');
  return doc;
};
const offered = (doc: ArchitectureDoc, id: string) => run(doc).regimes.baseline.nodes[id]!.offered;

describe('A§8.4 what follows a store', () => {
  it.each(['nosql.dynamodb', 'objectStorage.s3', 'rdbms.postgres', 'search.opensearch'])(
    'each write to %s is one event for the work behind it',
    (store) => {
      const doc = withFeed(store);
      expect(offered(doc, 'relay').writeRps).toBeCloseTo(WRITES);
      expect(offered(doc, 'mail').writeRps).toBeCloseTo(WRITES);
    },
  );

  it('and that work is on the bill: 200 emails a second at $2 a hundred thousand', () => {
    const { cost } = run(withFeed('nosql.dynamodb'));
    if (cost.status !== 'AVAILABLE') throw new Error('not priced');
    const emails = cost.lines.find((l) => l.nodeId === 'mail' && /email/i.test(l.item))!;
    expect(emails.quantity).toBeCloseTo(WRITES * MONTH_SEC, 0);
    expect(cost.byNode['mail']! / 1e6).toBeGreaterThan((WRITES * MONTH_SEC * 2) / 100_000);
  });

  it('every feed gets a copy, and reads are not events', () => {
    const doc = withFeed('nosql.dynamodb');
    doc.nodes.push({ ...node(doc, 'relay'), id: 'audit', label: 'audit' });
    doc.edges.push({
      id: 'orders__audit',
      source: 'orders',
      target: 'audit',
      mode: 'async',
      carries: 'auto',
    });
    const feed = doc.edges.find((e) => e.id === 'app__orders')!;
    feed.carries = 'both';
    for (const id of ['relay', 'audit'])
      expect(offered(doc, id)).toMatchObject({ readRps: 0, writeRps: expect.closeTo(WRITES) });
  });

  it('a feed marked as reads still carries the changes', () => {
    expect(offered(withFeed('nosql.dynamodb', 'reads'), 'relay').writeRps).toBeCloseTo(WRITES);
  });

  it('a share on the feed is respected', () => {
    const doc = withFeed('nosql.dynamodb');
    doc.edges.find((e) => e.id === 'orders__relay')!.share = { write: 0.05 };
    expect(offered(doc, 'mail').writeRps).toBeCloseTo(WRITES * 0.05);
  });

  it('nobody waits for it: the request paths and the store stay as they were', () => {
    const doc = withFeed('nosql.dynamodb');
    const bare = JSON.parse(JSON.stringify(doc)) as ArchitectureDoc;
    bare.edges = bare.edges.filter((e) => e.source !== 'orders' && e.source !== 'relay');
    bare.nodes = bare.nodes.filter((n) => n.id !== 'relay' && n.id !== 'mail');
    const [fed, plain] = [run(doc), run(bare)];
    expect(fed.regimes.baseline.latency.e2eMs).toBe(plain.regimes.baseline.latency.e2eMs);
    expect(offered(doc, 'orders')).toEqual(offered(bare, 'orders'));
  });
});
