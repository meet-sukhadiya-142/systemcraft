import type { ArchitectureDoc, Workload } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, run } from './helpers.js';

// A§8.6 · every reader of a stream has its own place in it (errata 2026-12-26). A worker takes 500 messages a second at
// most and 475 for good.

const PARTS: Record<string, [variant: string, config?: Record<string, unknown>]> = {
  web: ['client.web'],
  lb: ['loadBalancer.alb'],
  app: ['compute.fargate', { replicas: 40 }],
  stream: ['stream.kinesis', { shards: 40 }],
  fast: ['worker.fargate'],
  slow: ['worker.fargate'],
  a: ['nosql.dynamodb'],
  b: ['nosql.dynamodb'],
};
type Link = [string, string, 'sync' | 'async', { write: number }?];
function design(
  workers: Record<string, number>,
  { part, ...workload }: Partial<Workload> & { part?: number } = {},
): ArchitectureDoc {
  const links: Link[] = [
    ['web', 'lb', 'sync'],
    ['lb', 'app', 'sync'],
    ['app', 'stream', 'async'],
    ['stream', 'fast', 'async'],
    ['fast', 'a', 'sync'],
    ['stream', 'slow', 'async', part === undefined ? undefined : { write: part }],
    ['slow', 'b', 'sync'],
  ];
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Readers',
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'x',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    nodes: Object.entries(PARTS)
      .filter(([id]) => (id !== 'slow' && id !== 'b') || 'slow' in workers)
      .map(([id, [variant, config]]) => {
        const found = bundles.catalog.variants.find((v) => v.id === variant)!;
        const replicas = workers[id] === undefined ? {} : { replicas: workers[id] };
        return {
          id,
          type: found.family,
          variant,
          label: id,
          config: { ...config, ...replicas },
          ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
        };
      }),
    edges: links
      .filter(([from, to]) => 'slow' in workers || (from !== 'slow' && to !== 'slow'))
      .map(([source, target, mode, share]) => ({
        id: `${source}__${target}`,
        source,
        target,
        mode,
        carries: 'writes',
        ...(share === undefined ? {} : { share }),
      })),
    workload: { rps: 2000, readShare: 0, payloadKB: 1, asyncTargetSec: 300, ...workload },
    constraints: { monthlyBudgetUsd: 1e6, maxLatencyMs: 5000, feasibilityMode: 'no_critical' },
    layout: {},
  } as unknown as ArchitectureDoc;
}
const at = (doc: ArchitectureDoc, regime: 'baseline' | 'peak' | 'recovery' = 'baseline') => {
  const found = run(doc).regimes[regime]!;
  const taken = (id: string) => found.nodes[id]!.offered.writeRps;
  return { nodes: found.nodes, queue: found.queues['stream']!, taken };
};

describe('the readers of a stream', () => {
  it('a slow one falls behind alone: the others take, and show, everything', () => {
    const { nodes, queue, taken } = at(design({ fast: 5, slow: 1 }));
    expect([taken('fast'), taken('slow')]).toEqual([2000, 475]);
    expect(nodes['fast']!.rho).toBeCloseTo(0.8);
    // The one that is behind makes the stream Critical, and is named with its own pace.
    expect(nodes['stream']).toMatchObject({ health: 'critical' });
    expect(queue.drainRateMps).toBe(475);
    expect(queue.readers?.['slow']).toMatchObject({ drainRateMps: 475 });
    expect(queue.readers?.['fast']).toMatchObject({ drainRateMps: 2375, peakBacklog: 0 });
  });

  it('the load of one does not depend on the size of another', () => {
    const load = (slow: number) => at(design({ fast: 5, slow })).nodes['fast']!.rho;
    expect(load(1)).toBe(load(20));
  });

  it('a reader of a part needs only the size for that part', () => {
    const { nodes, queue, taken } = at(design({ fast: 5, slow: 1 }, { part: 0.1 }));
    expect(taken('slow')).toBeCloseTo(200);
    expect(nodes['slow']!.rho).toBeCloseTo(0.4);
    expect(queue.readers?.['slow']!.peakBacklog).toBe(0);
    expect(nodes['stream']!.health).not.toBe('critical');
  });

  it('after a peak only the one with a backlog works it off', () => {
    const peak = { multiplier: 3, durationSec: 600, perMonth: 4 };
    const doc = design({ fast: 5, slow: 2 }, { rps: 700, peak });
    expect([at(doc, 'peak').taken('fast'), at(doc, 'peak').taken('slow')]).toEqual([2100, 950]);
    const recovery = at(doc, 'recovery');
    expect([recovery.taken('fast'), recovery.taken('slow')]).toEqual([700, 950]);
    // 600 s of 2,100 against 950, worked off at 950 against 700.
    expect(at(doc, 'peak').queue.readers?.['slow']!.peakBacklog).toBeCloseTo(690000);
  });

  it('a stream with one reader is as before, and a queue still shares its work out', () => {
    const { queue, taken } = at(design({ fast: 2 }));
    expect([taken('fast'), queue.drainRateMps, queue.readers]).toEqual([950, 950, undefined]);
    const shared = design({ fast: 2, slow: 3 });
    const stream = shared.nodes.find((n) => n.id === 'stream')!;
    Object.assign(stream, { type: 'queue', variant: 'queue.sqs', config: {} });
    expect(at(shared).queue.drainRateMps).toBeCloseTo(2375);
  });
});
