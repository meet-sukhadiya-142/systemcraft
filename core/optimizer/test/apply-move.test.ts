import {
  type ArchitectureDoc,
  architectureDocSchema,
  isMoveError,
  type Move,
} from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4Json from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b6Json from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { applyMove } from '../src/index.js';
import { copy, i1, run } from './helpers.js';

const move = (moveId: Move['moveId'], target: string, params: Move['params'] = {}): Move => ({
  moveId,
  targetIds: [target],
  params,
});
function applied(doc: ArchitectureDoc, m: Move): ArchitectureDoc {
  const next = applyMove(doc, m);
  if (isMoveError(next)) throw new Error(next.message);
  expect(architectureDocSchema.safeParse(next).error).toBeUndefined();
  return next;
}
const chain = (doc: ArchitectureDoc, from: string, to: string): string[] => {
  const path = [from];
  while (path.at(-1) !== to) {
    const out = doc.edges.filter((e) => e.source === path.at(-1));
    if (out.length !== 1 || !out[0]) break;
    path.push(out[0].target);
  }
  return path;
};

describe('SCN-05 apigw_to_alb', () => {
  it('reuses the I1 load balancer and charges it once', () => {
    const before = i1();
    const next = applied(before, move('apigw_to_alb', 'gw'));
    expect(before).toEqual(i1());
    expect(next.nodes.map((n) => n.id)).not.toContain('gw');
    expect(next.layout).not.toHaveProperty('gw');
    expect(next.edges.find((e) => e.id === 'client__lb')).toMatchObject({
      source: 'client',
      target: 'lb',
    });
    expect(next.nodes.filter((n) => n.variant === 'loadBalancer.alb')).toHaveLength(1);
    const { cost, regimes } = run(next);
    expect(cost).toMatchObject({ status: 'AVAILABLE', totalMicroUsd: 946_140_879 });
    expect(regimes.baseline.latency.e2eMs).toBeCloseTo(35.45, 2);
  });

  it('keeps WAF in B.3 (D-47 removed its waiting room)', () => {
    const next = applied(copy<ArchitectureDoc>(b3Json), move('apigw_to_alb', 'gw'));
    expect(chain(next, 'cdn', 'checkout')).toEqual(['cdn', 'waf', 'lb', 'checkout']);
  });

  it('puts one ALB in the gateway’s place when the route has none', () => {
    const doc = i1();
    doc.nodes = doc.nodes.filter((n) => n.id !== 'lb');
    doc.edges = doc.edges.flatMap((e) =>
      e.source === 'lb' ? [] : [e.target === 'lb' ? { ...e, target: 'app' } : e],
    );
    delete doc.layout['lb'];
    const next = applied(doc, move('apigw_to_alb', 'gw'));
    expect(chain(next, 'client', 'app')).toEqual(['client', 'lb', 'app']);
    expect(run(next).cost).toMatchObject({ status: 'AVAILABLE', totalMicroUsd: 946_140_879 });
  });

  it('makes an internal load balancer the entrance, and otherwise keeps it', () => {
    const internal = i1();
    const lb = internal.nodes.find((n) => n.id === 'lb')!;
    lb.config = { ...lb.config, scheme: 'internal', publicIPv4Count: 0 };
    const next = applied(internal, move('apigw_to_alb', 'gw'));
    expect(next.nodes.some((n) => n.type === 'apiGateway')).toBe(false);
    expect(next.nodes.find((n) => n.id === 'lb')!.config).toMatchObject({
      scheme: 'internetFacing',
      publicIPv4Count: 2,
    });
  });

  it('refuses usage plans and a hop that changes the traffic', () => {
    for (const [json, id] of [
      [b4Json, 'apiGateway'],
      [b6Json, 'apiGateway'],
    ] as const) {
      const doc = copy<ArchitectureDoc>(json);
      const gateway = doc.nodes.find((n) => n.type === id);
      expect(applyMove(doc, move('apigw_to_alb', gateway!.id))).toMatchObject({
        code: 'E_MOVE_BLOCKED',
        ruleId: 'apigw_to_alb',
      });
    }
    const reshaped = i1();
    reshaped.edges.find((e) => e.source === 'gw')!.callsPerRequest = 2;
    expect(applyMove(reshaped, move('apigw_to_alb', 'gw'))).toMatchObject({
      code: 'E_MOVE_PRECONDITION',
    });
  });
});

describe('SCN-05 component swaps', () => {
  it('maps compute to Lambda at 512 MB with the longer of 28 ms and the CPU time', () => {
    const light = applied(i1(), move('swap', 'app', { target: 'serverless.lambda' }));
    expect(light.nodes.find((n) => n.id === 'app')).toMatchObject({
      type: 'serverless',
      variant: 'serverless.lambda',
      config: { memoryMB: 512, durationMs: 28 },
    });
    const heavy = i1();
    heavy.nodes.find((n) => n.id === 'app')!.config['cpuMsPerRequest'] = 20;
    // 20 ms of one vCPU at 512 of 1,769 MB takes 69.1 ms.
    expect(
      applied(heavy, move('swap', 'app', { target: 'serverless.lambda' })).nodes.find(
        (n) => n.id === 'app',
      )?.config,
    ).toMatchObject({ durationMs: 70 });
  });

  it('sends the writes of app__db through the queue, keeps its reads and loses no write', () => {
    const next = applied(i1(), move('make_async_via_queue', 'app__db'));
    expect(next.edges.find((e) => e.id === 'app__db')).toBeUndefined();
    expect(chain(next, 'queue', 'db')).toEqual(['queue', 'worker', 'db']);
    const db = (doc: ArchitectureDoc) => run(doc).regimes.baseline.nodes['db'];
    expect(db(next)?.offered).toMatchObject({ readRps: 200, writeRps: 200 });
    const both = i1();
    both.edges.find((e) => e.id === 'app__db')!.carries = 'both';
    expect(
      applied(both, move('make_async_via_queue', 'app__db')).edges.find((e) => e.id === 'app__db'),
    ).toMatchObject({ mode: 'sync', carries: 'reads' });
    expect(applyMove(i1(), move('make_async_via_queue', 'app__cache'))).toMatchObject({
      code: 'E_MOVE_PRECONDITION',
    });
  });

  it('puts a cache in front of a store and leaves its writes alone', () => {
    const bare = i1();
    bare.nodes = bare.nodes.filter((n) => n.id !== 'cache');
    bare.edges = bare.edges.filter((e) => e.source !== 'cache' && e.target !== 'cache');
    bare.edges.find((e) => e.id === 'app__db')!.carries = 'both';
    const next = applied(bare, move('add_cache', 'db'));
    expect(next.edges.filter((e) => e.target === 'db' || e.target === 'cache')).toEqual([
      expect.objectContaining({ id: 'app__db', source: 'app', carries: 'writes' }),
      expect.objectContaining({ source: 'app', target: 'cache', carries: 'reads' }),
      expect.objectContaining({ source: 'cache', target: 'db', carries: 'reads' }),
    ]);
    // The same traffic as I1, whose cache also keeps 75% of the reads from the database.
    expect(run(next).regimes.baseline.nodes['db']?.offered).toMatchObject({
      readRps: 200,
      writeRps: 200,
    });
    const half = applied(bare, move('add_cache', 'db', { hitPercent: 50 }));
    expect(run(half).regimes.baseline.nodes['db']?.offered.readRps).toBe(400);
    expect(applyMove(i1(), move('add_cache', 'db'))).toMatchObject({ code: 'E_MOVE_PRECONDITION' });
  });

  it('switches the capacity mode of DynamoDB and the zones of a database once', () => {
    const table = applied(i1(), move('swap', 'db', { target: 'nosql.dynamodb' }));
    const provisioned = applied(table, move('dynamo_capacity_mode', 'db'));
    expect(provisioned.nodes.find((n) => n.id === 'db')?.config).toMatchObject({
      capacityMode: 'provisioned',
    });
    const zones = applied(i1(), move('enable_multi_az', 'db'));
    expect(zones.nodes.find((n) => n.id === 'db')?.config).toMatchObject({
      deployment: 'multiAzInstance',
    });
    for (const [doc, m] of [
      [provisioned, move('dynamo_capacity_mode', 'db')],
      [i1(), move('dynamo_capacity_mode', 'db')],
      [zones, move('enable_multi_az', 'db')],
    ] as const)
      expect(applyMove(doc, m)).toMatchObject({ code: 'E_MOVE_PRECONDITION' });
  });

  it('answers moves that do not apply with an error, never a changed design', () => {
    for (const m of [
      move('swap', 'cache', { target: 'nosql.dynamodb' }),
      move('add_read_replicas', 'app', { count: 1 }),
      move('to_graviton', 'app'),
      move('apigw_rest_to_http', 'gw'),
      move('scale_vertical', 'nowhere', { tier: 'sql.large' }),
    ])
      expect(applyMove(i1(), m), m.moveId).toMatchObject({ code: 'E_MOVE_PRECONDITION' });
    expect(applyMove(i1(), move('add_cdn', 'app'))).toMatchObject({ code: 'E_MOVE_UNKNOWN' });
  });
});

describe('AIA-11 remove_optional', () => {
  /** I1 behind a CDN that reads and writes pass through, with an internal load balancer. */
  const behindCdn = (): ArchitectureDoc => {
    const doc = i1();
    const gw = doc.nodes.findIndex((n) => n.id === 'gw');
    doc.nodes[gw] = {
      id: 'gw',
      type: 'cdn',
      variant: 'cdn.cloudfront',
      label: 'Edge',
      config: { edgeHitRatio: 0.9 },
    };
    const lb = doc.nodes.find((n) => n.id === 'lb')!;
    lb.config = { ...lb.config, scheme: 'internal', publicIPv4Count: 0 };
    return doc;
  };
  const problem = (doc: ArchitectureDoc, id: string) => {
    const next = applyMove(doc, move('remove_optional', id));
    return isMoveError(next) ? next.code : null;
  };

  it('takes a CDN off the route: callers reach what was behind it, which now faces the internet', () => {
    const before = behindCdn();
    const next = applied(before, move('remove_optional', 'gw'));
    expect(before).toEqual(behindCdn());
    expect(next.nodes.map((n) => n.id)).not.toContain('gw');
    expect(next.edges.find((e) => e.id === 'client__lb')).toMatchObject({
      mode: 'sync',
      carries: 'both',
    });
    expect(next.nodes.find((n) => n.id === 'lb')?.config).toMatchObject({
      scheme: 'internetFacing',
      publicIPv4Count: 2,
    });
    // Every read now reaches the service: nothing is hidden by leaving the CDN out.
    expect(run(next).regimes.baseline.nodes['app']?.offered.readRps).toBe(800);
  });

  it('the files a CDN sent out leave by the next connection as large as they were', () => {
    const doc = behindCdn();
    doc.edges.find((e) => e.target === 'gw')!.payloadKB = 80;
    const next = applied(doc, move('remove_optional', 'gw'));
    expect(next.edges.find((e) => e.id === 'client__lb')?.payloadKB).toBe(80);
    const egress = (d: ArchitectureDoc) => {
      const { cost } = run(d);
      if (cost.status !== 'AVAILABLE') throw new Error('no cost');
      return cost.lines.find((l) => /Data transfer out|Internet egress/.test(l.item))?.quantity;
    };
    expect(egress(next)).toBeCloseTo(egress(doc)!, 6);
    // Pages already use the next connection, at their own size: one connection cannot have both.
    doc.edges.push({
      id: 'client__lb',
      source: 'client',
      target: 'lb',
      mode: 'sync',
      carries: 'both',
    });
    expect(problem(doc, 'gw')).toBe('E_MOVE_PRECONDITION');
  });

  it('keeps a CDN that serves files from a bucket, which must not face the internet itself', () => {
    const doc = behindCdn();
    doc.nodes.push({
      id: 'media',
      type: 'objectStorage',
      variant: 'objectStorage.s3',
      label: 'Media',
      config: {},
    });
    doc.edges.push({
      id: 'gw__media',
      source: 'gw',
      target: 'media',
      mode: 'sync',
      carries: 'reads',
    });
    expect(problem(doc, 'gw')).toBe('E_MOVE_PRECONDITION');
  });

  it('takes a cache away: its reads go to the database it stood in front of', () => {
    const next = applied(i1(), move('remove_optional', 'cache'));
    expect(next.nodes.map((n) => n.id)).not.toContain('cache');
    const toDb = next.edges.filter((e) => e.target === 'db');
    expect(toDb).toMatchObject([{ source: 'app', mode: 'sync', carries: 'both' }]);
    expect(run(next).regimes.baseline.nodes['db']?.offered).toMatchObject({
      readRps: 800,
      writeRps: 200,
    });
  });

  it('refuses a cache that is the only store, and every part whose worth the figures cannot show', () => {
    const alone = i1();
    alone.edges = alone.edges.filter((e) => e.source !== 'cache');
    expect(problem(alone, 'cache')).toBe('E_MOVE_PRECONDITION');
    for (const id of ['client', 'lb', 'app', 'db', 'gw'])
      expect(problem(i1(), id)).toBe('E_MOVE_PRECONDITION');
    expect(problem(copy<ArchitectureDoc>(b3Json), 'waf')).toBe('E_MOVE_PRECONDITION');
  });
});
