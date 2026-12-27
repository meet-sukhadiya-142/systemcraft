import type { ArchitectureDoc, CapabilityId, EdgeSpec, InputOrigins } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { sidePaths, type SystemKind, type TrafficUses, withTrafficShares } from '../src/index.js';
import { drawn } from './helpers.js';

// AIA-10 · which connections are side paths, and what share of the traffic an AI draft assumes for each.

const VARIANTS: Record<string, string> = {
  web: 'client.web',
  cdn: 'cdn.cloudfront',
  lb: 'loadBalancer.alb',
  gateway: 'apiGateway.rest',
  app: 'compute.fargate',
  api: 'compute.fargate',
  db: 'rdbms.postgres',
  db2: 'nosql.dynamodb',
  cache: 'cache.redis',
  search: 'search.opensearch',
  indexer: 'serverless.lambda',
  media: 'objectStorage.s3',
  approval: 'workflow.stepFunctions',
  orderq: 'queue.sqs',
  checkout: 'worker.fargate',
  mailq: 'queue.sqs',
  mailer: 'serverless.lambda',
  email: 'email.ses',
  pay: 'external.payment',
  pay2: 'external.payment',
  pay3: 'external.payment',
  hotel: 'external.api',
  rail: 'external.api',
  bus: 'pubsub.eventbridge',
  usage: 'stream.kinesis',
  cron: 'scheduler.eventbridge',
  jobs: 'serverless.lambda',
};
const CARRIES = { r: 'reads', w: 'writes', b: 'both', a: 'auto' } as const;

/** `app>orderq:~w`: from, to, `~` when nobody waits for it, and what it carries. */
const design = (...connections: string[]): ArchitectureDoc => {
  const edges = connections.map((text): EdgeSpec => {
    const [, source = '', target = '', later, carries] =
      /^(\w+)>(\w+):(~?)([rwba])$/.exec(text) ?? [];
    return {
      id: `${source}-${target}`,
      source,
      target,
      mode: later ? 'async' : 'sync',
      carries: CARRIES[carries as keyof typeof CARRIES],
    };
  });
  const ids = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Test',
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'test',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    nodes: ids.map((id) => {
      return { id, label: id, ...drawn(VARIANTS[id] ?? id) };
    }) as ArchitectureDoc['nodes'],
    edges,
    workload: { rps: 100, readShare: 0.8, payloadKB: 4 },
    constraints: { maxLatencyMs: 300, monthlyBudgetUsd: 1000, feasibilityMode: 'no_critical' },
    layout: {},
  };
};
const ALL: CapabilityId[] = ['payments.checkout', 'workflow.approvals', 'media.storage'];
const SHOP: SystemKind = { domain: 'marketplace', capabilities: ALL };
const BOOKING: SystemKind = {
  domain: 'marketplace',
  capabilities: [...ALL, 'inventory.reservation', 'integration.third_party'],
};
const shared = (doc: ArchitectureDoc, system: SystemKind, uses: TrafficUses = {}) => {
  const { doc: after } = withTrafficShares({ doc, inputOrigins: {} }, system, uses);
  return Object.fromEntries(after.edges.flatMap((e) => (e.share ? [[e.id, e.share]] : [])));
};
const kinds = (...connections: string[]) => Object.fromEntries(sidePaths(design(...connections)));

/** Reads and writes both become a usage event, as `rw_to_w` draws it. */
const metered = (doc: ArchitectureDoc): ArchitectureDoc => ({
  ...doc,
  edges: doc.edges.map((e) =>
    e.id === 'app-usage' ? { ...e, classMap: { read: { write: 1 }, write: { write: 1 } } } : e,
  ),
});

const FRONT = ['web>lb:b', 'lb>app:b', 'app>db:b'];
const ORDERS = ['orderq>checkout:~w', 'checkout>pay:w', 'checkout>db:w'];
const MAIL = ['mailq>mailer:~w', 'mailer>email:w'];

describe('AIA-10 the side paths of a design', () => {
  it('an order is marked once, on the connection where it leaves the main road', () => {
    const paths = kinds(...FRONT, 'app>orderq:~w', ...ORDERS, 'checkout>mailq:~w', ...MAIL);
    expect(paths).toEqual({ 'app-orderq': 'order' });
  });

  it('a payment called directly, an approval, search and uploads are side paths', () => {
    expect(
      kinds(
        ...FRONT,
        'web>cdn:r',
        'cdn>media:r',
        'app>pay:w',
        'app>approval:~w',
        'approval>db:w',
        'app>search:r',
        'app>media:w',
      ),
    ).toEqual({
      'app-pay': 'order',
      'app-approval': 'approval',
      'app-search': 'search',
      'app-media': 'upload',
    });
  });

  it('a workflow that calls an outside supplier is an order, not an approval', () => {
    expect(kinds(...FRONT, 'app>approval:~w', 'approval>checkout:w', 'checkout>hotel:w')).toEqual({
      'app-approval': 'order',
    });
  });

  it('the main road goes on through a service behind another one', () => {
    expect(kinds('web>gateway:b', 'gateway>app:b', 'app>api:b', 'api>db:b', 'api>pay:w')).toEqual({
      'api-pay': 'order',
    });
  });

  it('the only way for the writes is the main road: what follows it is marked instead', () => {
    const paths = kinds('web>lb:b', 'lb>app:b', 'app>db:r', 'app>orderq:~w', ...ORDERS);
    expect(paths).toEqual({ 'checkout-pay': 'order' });
  });

  it('a search index or bucket that serves everything keeps everything', () => {
    expect(kinds('web>lb:b', 'lb>app:b', 'app>search:r', 'app>media:w')).toEqual({});
  });

  it('a topic with other work behind it is marked after the topic', () => {
    const topic = [...FRONT, 'app>bus:~w', 'bus>mailq:~w', ...MAIL];
    expect(kinds(...topic)).toEqual({ 'app-bus': 'order' });
    expect(kinds(...topic, 'bus>indexer:~w', 'indexer>search:w')).toEqual({ 'bus-mailq': 'order' });
  });

  it('the change feed of a database is followed: its emails are orders, its search index is not', () => {
    const feed = [...FRONT, 'db>jobs:~w'];
    expect(kinds(...feed, 'jobs>mailq:~w', ...MAIL)).toEqual({ 'db-jobs': 'order' });
    // The live booking draft of 2026-12-25: one relay for the index and the confirmations.
    expect(kinds(...feed, 'jobs>search:w', 'jobs>mailq:~w', ...MAIL)).toEqual({
      'jobs-mailq': 'order',
    });
    // Through a stream, and with a note of what was sent.
    expect(
      kinds(
        ...FRONT,
        'db>usage:~w',
        'usage>indexer:~w',
        'indexer>search:w',
        'usage>mailer:~w',
        'mailer>email:w',
        'mailer>db2:w',
      ),
    ).toEqual({ 'usage-mailer': 'order' });
  });

  it('the feed of a database that only gets orders already carries only orders', () => {
    const own = ['checkout>db2:w', 'db2>mailer:~w', 'mailer>email:w'];
    expect(kinds(...FRONT, 'app>orderq:~w', 'orderq>checkout:~w', ...own)).toEqual({
      'app-orderq': 'order',
    });
  });

  it('a call to an outside service is a side path of its own, also behind a change feed', () => {
    const hotel = ['orderq>checkout:~w', 'checkout>hotel:w'];
    expect(kinds(...FRONT, 'app>orderq:~w', ...hotel)).toEqual({ 'app-orderq': 'outside' });
    // The live booking draft of 2026-12-25: one relay for the index, the hotel and the confirmations.
    const relay = ['db>jobs:~w', 'jobs>search:w', 'jobs>orderq:~w', ...hotel];
    expect(kinds(...FRONT, ...relay, 'jobs>mailq:~w', ...MAIL)).toEqual({
      'jobs-orderq': 'outside',
      'jobs-mailq': 'order',
    });
    const doc = design(...FRONT, ...relay);
    expect(shared(doc, BOOKING)).toEqual({ 'jobs-orderq': { write: 0.05 } });
    // Only a booking is known to call its provider once an order.
    expect(shared(doc, { ...SHOP, capabilities: [...ALL, 'integration.third_party'] })).toEqual({});
  });

  it('scheduled work and metering are not side paths of the customers', () => {
    expect(kinds(...FRONT, 'app>usage:~b', 'cron>jobs:~w', 'jobs>mailq:~w', ...MAIL)).toEqual({});
  });

  it('a loop ends', () => {
    expect(kinds(...FRONT, 'app>orderq:~w', ...ORDERS, 'checkout>orderq:~w')).toEqual({
      'app-orderq': 'order',
    });
  });
});

describe('AIA-10 the assumed shares', () => {
  const doc = design(
    ...FRONT,
    'app>orderq:~w',
    ...ORDERS,
    'app>approval:~w',
    'approval>db:w',
    'app>search:r',
    'app>media:w',
  );

  it('depend on the type of system', () => {
    expect(shared(doc, SHOP)).toEqual({
      'app-orderq': { write: 0.15 },
      'app-approval': { write: 0.01 },
      'app-search': { read: 0.2 },
      'app-media': { write: 0.01 },
    });
    expect(shared(doc, BOOKING)).toMatchObject({
      'app-orderq': { write: 0.05 },
      'app-search': { read: 0.3 },
      'app-media': { write: 0.05 },
    });
    expect(shared(doc, { ...SHOP, domain: 'generic' })).toEqual(shared(doc, SHOP));
    expect(shared(doc, { ...SHOP, domain: 'data_pipeline' })).toEqual({});
  });

  it('every write of a flash sale stays an order', () => {
    expect(shared(doc, { ...SHOP, domain: 'flash_sale' })).toEqual({
      'app-search': { read: 0.1 },
    });
  });

  describe('of a SaaS', () => {
    const SAAS: SystemKind = {
      domain: 'saas',
      capabilities: ['billing.subscriptions', 'billing.usage_metering'],
    };
    const METER = ['app>usage:~b', 'usage>jobs:~w', 'jobs>db2:w', 'app>db2:r'];
    // The live SaaS draft of 2026-12-25: billing is fed by the schedule and by the service.
    const live = metered(design(...FRONT, ...METER, 'app>orderq:~w', 'cron>orderq:~w', ...ORDERS));

    it('few writes change a subscription, every request is metered, the schedule keeps its work', () => {
      expect(shared(live, SAAS)).toEqual({
        'app-usage': { read: 1, write: 1 },
        'app-orderq': { write: 0.01 },
      });
    });

    it('an email is not a subscription change, and with a checkout payments are not only that', () => {
      expect(shared(design(...FRONT, 'app>mailq:~w', ...MAIL), SAAS)).toEqual({});
      const shop: SystemKind = {
        ...SAAS,
        capabilities: [...SAAS.capabilities, 'payments.checkout'],
      };
      expect(shared(live, shop)).toEqual({ 'app-usage': { read: 1, write: 1 } });
    });
  });

  it('metering counts every request in any system, and both classes are marked as assumed', () => {
    const doc = metered(design(...FRONT, 'app>usage:~b', 'usage>jobs:~w', 'jobs>db2:w'));
    expect(sidePaths(doc).get('app-usage')).toBe('usage');
    const { doc: after, inputOrigins } = withTrafficShares(
      { doc, inputOrigins: {} },
      { domain: 'generic', capabilities: [] },
    );
    const at = after.edges.findIndex((e) => e.id === 'app-usage');
    expect(after.edges[at]?.share).toEqual({ read: 1, write: 1 });
    // The records are small, from the service to the store (RECORD_KB).
    const sizes = after.edges.flatMap((e, i) => (e.payloadKB === undefined ? [] : [i]));
    expect(sizes.map((i) => after.edges[i]?.id)).toEqual(['app-usage', 'usage-jobs', 'jobs-db2']);
    expect(inputOrigins).toEqual({
      [`/edges/${at}/share/read`]: 'assumed',
      [`/edges/${at}/share/write`]: 'assumed',
      ...Object.fromEntries(sizes.map((i) => [`/edges/${i}/payloadKB`, 'assumed'])),
    });
  });

  describe('that the requirement gives', () => {
    const ANY: SystemKind = { domain: 'generic', capabilities: ['payments.checkout'] };
    /** The card payment system of the review: 2% of payments go to a fraud review, not the shop's 15%. */
    const cards = design(
      ...FRONT,
      'app>orderq:~w',
      'orderq>checkout:~w',
      'checkout>db2:w',
      'app>bus:~w',
      'bus>jobs:~w',
    );
    cards.workload.readShare = 0.6;
    cards.nodes.find((n) => n.id === 'checkout')!.label = 'Fraud review worker';
    const said = (value: number, of: 'requests' | 'writes', words: string, purposes = {}) => ({
      shares: [{ value, of, words }],
      purposes,
    });
    const apply = (s: ReturnType<typeof said>, uses: TrafficUses = {}) => {
      const { doc, inputOrigins } = withTrafficShares(
        { doc: cards, inputOrigins: {} as InputOrigins },
        ANY,
        uses,
        s,
      );
      const at = doc.edges.findIndex((e) => e.id === 'app-orderq');
      return [doc.edges[at]?.share, inputOrigins[`/edges/${at}/share/write`]];
    };

    it('its own figure wins over ours, on the connection it is about, and is marked as from the text', () => {
      const flagged = '2% of transactions are flagged for review';
      expect(apply(said(0.02, 'writes', flagged))).toEqual([{ write: 0.02 }, 'draft']);
      expect(apply(said(0.02, 'writes', flagged), { 'app-orderq': 'some' })[0]).toEqual({
        write: 0.02,
      });
      // What the model says a connection is for counts as well.
      const purposes = { 'app-bus': 'Flagged cases' };
      const { doc } = withTrafficShares(
        { doc: cards, inputOrigins: {} },
        ANY,
        {},
        said(0.02, 'writes', '2% are flagged', purposes),
      );
      expect(doc.edges.find((e) => e.id === 'app-bus')?.share).toEqual({ write: 0.02 });
    });

    it('a part of all requests is a larger part of the changes', () => {
      expect(apply(said(0.1, 'requests', '10% of visitors need a review'))[0]).toEqual({
        write: 0.25,
      });
    });

    it('a figure about something else is not used anywhere', () => {
      const [share] = apply(said(0.05, 'writes', '5% of parcels are returned'));
      expect(share).toBeUndefined();
    });
  });

  describe('that the model names the use of', () => {
    const ANY: SystemKind = { domain: 'generic', capabilities: [] };
    // The live ride-hailing draft of 2026-12-25: a stream has no dead-letter setting, so the queue is drawn.
    const ride = design(
      ...FRONT,
      'app>usage:~w',
      'usage>jobs:~w',
      'jobs>db2:w',
      'jobs>orderq:~w',
      'orderq>checkout:~w',
      'checkout>db2:w',
    );

    it('a recovery queue gets only what failed', () => {
      expect(shared(ride, ANY)).toEqual({});
      expect(shared(ride, ANY, { 'jobs-orderq': 'on_failure' })).toEqual({
        'jobs-orderq': { write: 0.001 },
      });
    });

    it('never takes away the only way the work has, whatever the model says', () => {
      const only = design(...FRONT, 'app>orderq:~w', 'orderq>checkout:~w', 'checkout>db2:w');
      for (const use of ['on_failure', 'some'] as const)
        expect(shared(only, ANY, { 'orderq-checkout': use, 'checkout-db2': use })).toEqual({});
      const both = { 'jobs-orderq': 'on_failure', 'jobs-db2': 'on_failure' } as const;
      expect(shared(ride, ANY, both)).toEqual({});
    });

    it('a database keeps every write, and somebody who waits for the answer is not a failure path', () => {
      expect(shared(ride, ANY, { 'app-db': 'some', 'jobs-db2': 'some' })).toEqual({});
      const sync = design(...FRONT, 'app>api:w', 'api>db2:w');
      expect(shared(sync, ANY, { 'app-api': 'on_failure' })).toEqual({});
    });

    it('some of the changes is the share of its kind, else a cautious estimate', () => {
      const pay = design(...FRONT, 'app>orderq:~w', ...ORDERS);
      // The label stands in for the capability the extraction missed.
      expect(shared(pay, ANY)).toEqual({});
      expect(shared(pay, ANY, { 'app-orderq': 'some' })).toEqual({ 'app-orderq': { write: 0.15 } });
      const audit = design(...FRONT, 'app>bus:~w', 'bus>jobs:~w', 'jobs>db2:w');
      expect(shared(audit, ANY, { 'app-bus': 'some' })).toEqual({ 'app-bus': { write: 0.05 } });
      // Every write of a flash sale is an order (B.3).
      const sale: SystemKind = { domain: 'flash_sale', capabilities: ALL };
      expect(shared(pay, sale, { 'app-orderq': 'some' })).toEqual({});
    });

    it('a reduction is made once on a path, never again behind it', () => {
      const doc = design(...FRONT, 'app>orderq:~w', ...ORDERS, 'checkout>mailq:~w', ...MAIL);
      const uses = {
        'app-orderq': 'some',
        'checkout-mailq': 'some',
        'checkout-pay': 'some',
      } as const;
      expect(shared(doc, SHOP, uses)).toEqual({ 'app-orderq': { write: 0.15 } });
    });

    it('a record of every request takes the reads too, however the connection was drawn', () => {
      const doc = design(...FRONT, 'app>usage:~w', 'usage>jobs:~w', 'jobs>db2:w');
      const { doc: after } = withTrafficShares({ doc, inputOrigins: {} }, ANY, {
        'app-usage': 'every_request',
      });
      expect(after.edges.find((e) => e.id === 'app-usage')).toMatchObject({
        carries: 'both',
        classMap: { read: { write: 1 }, write: { write: 1 } },
        share: { read: 1, write: 1 },
      });
    });

    it('an outside service that every request asks gets the reads too, beside a cache', () => {
      const doc = design(...FRONT, 'app>cache:r', 'cache>db:r', 'app>hotel:b', 'app>pay:b');
      const after = withTrafficShares({ doc, inputOrigins: {} }, ANY, {
        'app-hotel': 'every_request',
        'app-pay': 'every_request',
        'app-db': 'every_request',
      });
      const edge = (id: string) => after.doc.edges.find((e) => e.id === id);
      expect(edge('app-hotel')).toMatchObject({ carries: 'both', share: { read: 1, write: 1 } });
      expect(edge('app-hotel')?.classMap).toBeUndefined();
      // A payment follows an order and a database is the main way, whatever the model says.
      expect(edge('app-pay')?.share?.read).toBeUndefined();
      expect(edge('app-db')?.share).toBeUndefined();
    });

    describe('and that are records of requests', () => {
      // The live SaaS draft of 2026-12-26: the service also wrote to the usage table to enforce quotas.
      const quota = design(...FRONT, 'app>usage:~b', 'usage>jobs:~w', 'jobs>db2:w', 'app>db2:b');
      const rw = { read: { write: 1 }, write: { write: 1 } };
      for (const id of ['app-usage', 'app-db2'])
        quota.edges.find((e) => e.id === id)!.classMap = rw;
      const apply = (doc: ArchitectureDoc, payloadKB = 4, uses: TrafficUses = {}) => {
        const { doc: after, inputOrigins } = withTrafficShares(
          { doc: { ...doc, workload: { ...doc.workload, payloadKB } }, inputOrigins: {} },
          ANY,
          uses,
        );
        const edge = (id: string) => after.edges.find((e) => e.id === id)!;
        return { edge, inputOrigins, sizes: after.edges.map((e) => e.payloadKB) };
      };

      it('the record is small all the way to its store, the request keeps its size', () => {
        const { edge, inputOrigins } = apply(quota);
        for (const id of ['app-usage', 'usage-jobs', 'jobs-db2'])
          expect(edge(id).payloadKB).toBe(1);
        for (const id of ['web-lb', 'app-db', 'app-db2'])
          expect(
            quota.edges.some((e) => e.id === id) ? edge(id).payloadKB : undefined,
          ).toBeUndefined();
        expect(Object.keys(inputOrigins).filter((k) => k.endsWith('payloadKB'))).toHaveLength(3);
        // Never made larger than the request itself.
        expect(apply(quota, 0.5).sizes.every((s) => s === undefined)).toBe(true);
      });

      it('a request is counted once: beside its record, the service only checks the quota', () => {
        const { edge } = apply(quota);
        expect(edge('app-db2')).toMatchObject({
          carries: 'both',
          classMap: { read: { read: 1 }, write: { read: 1 } },
          share: { read: 1 },
        });
        expect(edge('jobs-db2').classMap).toBeUndefined();
      });

      it('a direct count is kept when nothing else counts, or when it goes to another store', () => {
        const direct = design(...FRONT, 'app>db2:b');
        direct.edges.find((e) => e.id === 'app-db2')!.classMap = rw;
        expect(apply(direct).edge('app-db2').classMap).toEqual(rw);
        const other = design(
          ...FRONT,
          'app>usage:~b',
          'usage>jobs:~w',
          'jobs>media:w',
          'app>db2:b',
        );
        for (const id of ['app-usage', 'app-db2'])
          other.edges.find((e) => e.id === id)!.classMap = rw;
        expect(apply(other).edge('app-db2').classMap).toEqual(rw);
      });

      it('writes the service makes for the work itself are never taken for a count', () => {
        // The first live ad auction draft: bids and logs share one database.
        const bids = structuredClone(quota);
        bids.edges.find((e) => e.id === 'app-db2')!.carries = 'writes';
        expect(apply(bids).edge('app-db2')).toMatchObject({ carries: 'writes', classMap: rw });
      });

      it('work that is not a record keeps its size, whatever the model calls it', () => {
        // Click tracking: the events are the work, and the stream is the only way they have.
        const clicks = design('web>app:w', 'app>usage:~w', 'usage>jobs:~w', 'jobs>media:w');
        expect(apply(clicks, 4, { 'app-usage': 'every_request' }).sizes).toEqual(
          clicks.edges.map(() => undefined),
        );
        // A worker that also handles uploads does not only handle records.
        const joined = design(
          ...FRONT,
          'app>usage:~b',
          'usage>jobs:~w',
          'app>orderq:~w',
          'orderq>jobs:~w',
          'jobs>db2:w',
        );
        joined.edges.find((e) => e.id === 'app-usage')!.classMap = rw;
        expect(apply(joined).edge('jobs-db2').payloadKB).toBeUndefined();
      });
    });

    describe('and that it leaves out', () => {
      // The live flight booking draft of 2026-12-26: 180 searches became 30 for each airline.
      const search = design(...FRONT, 'app>cache:r', 'cache>db:r', 'app>hotel:r', 'app>rail:r');

      it('every read goes to each outside service the caller waits for, never a part of them', () => {
        expect(shared(search, ANY)).toEqual({ 'app-hotel': { read: 1 }, 'app-rail': { read: 1 } });
        // A word that means something else there does not hide the load either.
        expect(shared(search, ANY, { 'app-hotel': 'on_failure' })['app-hotel']).toEqual({
          read: 1,
        });
      });

      it('unless the model says only some need it, or a share is already set', () => {
        const uses = { 'app-hotel': 'some' } as const;
        expect(shared(search, ANY, uses)['app-hotel']).toEqual({ read: 0.05 });
        const own = structuredClone(search);
        own.edges.find((e) => e.id === 'app-hotel')!.share = { read: 0.4 };
        expect(shared(own, ANY)['app-hotel']).toEqual({ read: 0.4 });
      });

      it('a name does not add the writes to a connection drawn for reads', () => {
        const named = { 'app-hotel': 'every_request', 'app-rail': 'every_request' } as const;
        expect(shared(search, ANY, named)).toEqual(shared(search, ANY));
        const { doc } = withTrafficShares({ doc: search, inputOrigins: {} }, ANY, named);
        expect(doc.edges.find((e) => e.id === 'app-hotel')?.carries).toBe('reads');
      });

      it('a connection that is alone, async or into a store of ours needs none', () => {
        expect(shared(design('web>app:b', 'app>hotel:b'), ANY)).toEqual({});
        expect(shared(design(...FRONT, 'app>hotel:~w'), ANY)).toEqual({});
        expect(shared(design(...FRONT, 'app>db2:r'), ANY)).toEqual({});
      });

      it.each([
        [1, undefined],
        [2, 1 / 2],
        [3, 1 / 3],
      ])('a payment goes to one of %i providers', (count, write) => {
        const pays = ['pay', 'pay2', 'pay3'].slice(0, count);
        const doc = design(
          ...FRONT,
          'app>orderq:~w',
          'orderq>checkout:~w',
          'checkout>db2:w',
          ...pays.map((p) => `checkout>${p}:w`),
        );
        const all = shared(doc, SHOP);
        expect(all['app-orderq']).toEqual({ write: 0.15 });
        for (const p of pays)
          expect(all[`checkout-${p}`]).toEqual(write === undefined ? undefined : { write });
        // Called directly, the providers divide the orders, not every write.
        const direct = design(...FRONT, ...pays.map((p) => `app>${p}:w`));
        expect(shared(direct, SHOP)['app-pay']?.write).toBeCloseTo(0.15 / count);
      });
    });

    it('a schedule and a share that is already set are left alone', () => {
      const doc = design(...FRONT, 'cron>jobs:~w', 'jobs>db2:w', 'app>bus:~w', 'bus>jobs:~w');
      doc.edges.find((e) => e.id === 'app-bus')!.share = { write: 0.4 };
      const uses = { 'cron-jobs': 'some', 'app-bus': 'some' } as const;
      expect(shared(doc, ANY, uses)).toEqual({ 'app-bus': { write: 0.4 } });
    });
  });

  it('need the capability: a queue, workflow or bucket may be there for something else', () => {
    expect(Object.keys(shared(doc, { domain: 'marketplace', capabilities: [] }))).toEqual([
      'app-search',
    ]);
  });

  it('are marked as assumed, never replace a share, and leave the design as it was', () => {
    const before = design(...FRONT, 'app>pay:w', 'app>search:r');
    before.edges[3] = { ...before.edges[3]!, share: { write: 0.4 } };
    const copy = structuredClone(before);
    const after = withTrafficShares(
      { doc: before, inputOrigins: { '/workload/rps': 'user' } },
      SHOP,
    );
    expect(before).toEqual(copy);
    expect(after.doc.edges[3]?.share).toEqual({ write: 0.4 });
    expect(after.inputOrigins).toEqual({
      '/workload/rps': 'user',
      '/edges/4/share/read': 'assumed',
    });
  });
});
