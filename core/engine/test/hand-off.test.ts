import type { ArchitectureDoc } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, run } from './helpers.js';

// A§8.8 · Async: delay = dispatch hop + acknowledgement/enqueue only; stop before the consumer (errata 2026-12-27).

type Link = [string, string, 'sync' | 'async', { hopLatencyMs?: number }?];
function design(
  parts: Record<string, [variant: string, config?: Record<string, unknown>]>,
  links: Link[],
): ArchitectureDoc {
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Hand-off',
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'x',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    nodes: Object.entries(parts).map(([id, [variant, config]]) => {
      const found = bundles.catalog.variants.find((v) => v.id === variant)!;
      return {
        id,
        type: found.family,
        variant,
        label: id,
        config: { ...config },
        ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
      };
    }),
    edges: links.map(([source, target, mode, more]) => ({
      id: `${source}__${target}`,
      source,
      target,
      mode,
      carries: 'writes',
      ...more,
    })),
    workload: { rps: 100, readShare: 0, payloadKB: 1, asyncTargetSec: 300 },
    constraints: { monthlyBudgetUsd: 1e6, maxLatencyMs: 5000, feasibilityMode: 'no_critical' },
    layout: {},
  } as unknown as ArchitectureDoc;
}
const latency = (doc: ArchitectureDoc) => run(doc).regimes.baseline.latency;

const WEB = { web: ['client.web'], lb: ['loadBalancer.alb'], app: ['compute.fargate'] } as const;
const REST = { work: ['worker.fargate', { replicas: 4 }], table: ['nosql.dynamodb'] } as const;
const via = (variant: string, more: Link[2] = 'async') =>
  design({ ...WEB, buffer: [variant], ...REST } as never, [
    ['web', 'lb', 'sync'],
    ['lb', 'app', 'sync'],
    ['app', 'buffer', more],
    ['buffer', 'work', 'async'],
    ['work', 'table', 'sync'],
  ]);

describe('a request that hands work over', () => {
  const alone = Number(
    latency(
      design(WEB as never, [
        ['web', 'lb', 'sync'],
        ['lb', 'app', 'sync'],
      ]),
    ).e2eMs,
  );

  it.each([
    ['queue.sqs', 10],
    ['stream.kinesis', 10],
    ['stream.msk', 5],
    ['pubsub.sns', 10],
    ['pubsub.eventbridge', 10],
  ])('waits until %s has accepted it, and for nothing behind it', (variant, ms) => {
    const { e2eMs, paths, criticalPath } = latency(via(variant));
    expect(Number(e2eMs)).toBeCloseTo(alone + ms, 9);
    // The step is on the path, so its hops still add up to the total.
    const write = paths.find((p) => p.class === 'write')!;
    expect(write.hops.at(-1)).toMatchObject({ nodeId: 'buffer', edgeId: 'app__buffer', ms });
    expect(write.hops.reduce((sum, h) => sum + Number(h.ms), 0)).toBeCloseTo(Number(e2eMs), 9);
    expect(criticalPath).toEqual(['lb', 'app', 'buffer']);
  });

  it('waits for the way there too, for every call it makes', () => {
    const doc = via('queue.sqs');
    Object.assign(doc.edges[2]!, { hopLatencyMs: 3, callsPerRequest: 2 });
    expect(Number(latency(doc).e2eMs)).toBeCloseTo(alone + 2 * (3 + 10), 9);
  });

  it('straight from a device takes as long as the stream needs to accept it', () => {
    const doc = design({ web: ['client.web'], buffer: ['stream.kinesis'], ...REST } as never, [
      ['web', 'buffer', 'async'],
      ['buffer', 'work', 'async'],
      ['work', 'table', 'sync'],
    ]);
    expect(latency(doc).e2eMs).toBe(10);
  });

  it('does not wait for what a store sends on by itself, or for a call nobody answers', () => {
    const feed = (target: 'queue.sqs' | 'worker.lambda') =>
      design({ ...WEB, table: ['nosql.dynamodb'], next: [target] } as never, [
        ['web', 'lb', 'sync'],
        ['lb', 'app', 'sync'],
        ['app', 'table', 'sync'],
        ['table', 'next', 'async'],
      ]);
    expect(latency(feed('queue.sqs')).e2eMs).toBe(latency(feed('worker.lambda')).e2eMs);
    const called = design({ ...WEB, next: ['worker.lambda'] } as never, [
      ['web', 'lb', 'sync'],
      ['lb', 'app', 'sync'],
      ['app', 'next', 'async'],
    ]);
    expect(Number(latency(called).e2eMs)).toBeCloseTo(alone, 9);
  });
});
