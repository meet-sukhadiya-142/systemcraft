import type { ArchitectureDoc, CapabilityId, EdgeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { sidePaths, type SystemKind, withTrafficShares } from '../src/index.js';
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
  hotel: 'external.api',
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
const shared = (doc: ArchitectureDoc, system: SystemKind) => {
  const { doc: after } = withTrafficShares({ doc, inputOrigins: {} }, system);
  return Object.fromEntries(after.edges.flatMap((e) => (e.share ? [[e.id, e.share]] : [])));
};
const kinds = (...connections: string[]) => Object.fromEntries(sidePaths(design(...connections)));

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
