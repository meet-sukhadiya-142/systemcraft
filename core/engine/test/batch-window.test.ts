import type { ArchitectureDoc, Workload } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, run } from './helpers.js';

// A§8.6 · a batch behind a queue or stream has to be worked off within its window (errata 2026-12-27). A worker takes
// 500 messages a second at most and 475 for good, so 40 million records in 3 hours (3,703.7 a second) need 8 of them.

const PARTS: Record<string, [variant: string, config?: Record<string, unknown>]> = {
  web: ['client.web'],
  lb: ['loadBalancer.alb'],
  app: ['compute.fargate', { replicas: 4 }],
  files: ['source.batch'],
  buffer: ['queue.sqs'],
  loader: ['worker.fargate'],
  other: ['worker.fargate'],
  table: ['nosql.dynamodb'],
};
type Link = [string, string, 'sync' | 'async'];
const BATCH = { records: 40e6, windowSec: 10_800, runsPerMonth: 30 };

function design(
  loaders: number,
  options: {
    workload?: Partial<Workload>;
    /** A stream in place of the queue, with a second reader of this many tasks. */
    stream?: number;
    /** The service puts its writes on the same buffer. */
    shared?: boolean;
    feasibilityMode?: 'no_critical' | 'healthy_only';
  } = {},
): ArchitectureDoc {
  const { stream, shared, workload, feasibilityMode = 'no_critical' } = options;
  const parts = { ...PARTS };
  if (stream === undefined) delete parts['other'];
  else parts['buffer'] = ['stream.kinesis', { shards: 40 }];
  const links: Link[] = [
    ['web', 'lb', 'sync'],
    ['lb', 'app', 'sync'],
    ['app', shared ? 'buffer' : 'table', shared ? 'async' : 'sync'],
    ['files', 'buffer', 'async'],
    ['buffer', 'loader', 'async'],
    ['loader', 'table', 'sync'],
    ...(stream === undefined
      ? []
      : ([
          ['buffer', 'other', 'async'],
          ['other', 'table', 'sync'],
        ] satisfies Link[])),
  ];
  const replicas: Record<string, number | undefined> = { loader: loaders, other: stream };
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Nightly load',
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
      const own = replicas[id];
      return {
        id,
        type: found.family,
        variant,
        label: id,
        config: { ...config, ...(own === undefined ? {} : { replicas: own }) },
        ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
      };
    }),
    edges: links.map(([source, target, mode]) => ({
      id: `${source}__${target}`,
      source,
      target,
      mode,
      carries: 'writes',
    })),
    workload: {
      rps: 120,
      readShare: 0,
      payloadKB: 1,
      asyncTargetSec: 300,
      batch: BATCH,
      ...workload,
    },
    constraints: { monthlyBudgetUsd: 1e6, maxLatencyMs: 5000, feasibilityMode },
    layout: {},
  } as unknown as ArchitectureDoc;
}
const share = (doc: ArchitectureDoc, regime: 'baseline' | 'peak' = 'baseline') =>
  run(doc).regimes[regime]!.nodes['buffer']!.utilisation['batchWindow'];
const verdict = (doc: ArchitectureDoc) => run(doc).verdict.overall;

describe('a batch behind a queue', () => {
  it('that cannot finish within its window is not feasible, and the queue says why', () => {
    const result = run(design(4));
    expect(result.verdict.overall).toBe('INFEASIBLE');
    // 3,703.7 a second ÷ (4 × 500).
    expect(share(design(4))).toBeCloseTo(1.851852, 6);
    const failed = result.verdict.checks.filter((c) => c.status === 'FAIL');
    expect(failed.map((c) => [c.check, 'limiting' in c && c.limiting?.nodeId])).toEqual([
      ['throughput', 'buffer'],
    ]);
  });

  it('is Critical exactly when its workers finish too late at the pace they keep for good', () => {
    // 7 × 475 = 3,325 a second take 3.34 hours, 8 × 475 = 3,800 take 2.92.
    expect([7, 8].map((n) => verdict(design(n)))).toEqual(['INFEASIBLE', 'FEASIBLE']);
    expect(share(design(8))).toBeCloseTo(0.925926, 6);
  });

  it('keeps every part below 70% when the design has to be healthy', () => {
    const healthy = (n: number) => verdict(design(n, { feasibilityMode: 'healthy_only' }));
    expect([10, 11].map(healthy)).toEqual(['INFEASIBLE', 'FEASIBLE']);
  });

  it('shares the workers with the requests that use the same queue', () => {
    expect(share(design(8, { shared: true }))).toBeCloseTo((3703.7037 + 120) / 4000, 6);
    expect(verdict(design(8, { shared: true }))).toBe('INFEASIBLE');
    // An hour of 3× traffic falls into the 3 hours of the batch, not all three.
    const peak = { multiplier: 3, durationSec: 3600, perMonth: 30 };
    const busy = design(9, { shared: true, workload: { peak } });
    expect(share(busy, 'peak')).toBeCloseTo((3703.7037 + (360 + 2 * 120) / 3) / 4500, 6);
    expect(share(busy)).toBeUndefined();
  });

  it('is judged by the reader of a stream that is furthest behind', () => {
    expect(share(design(16, { stream: 4 }))).toBeCloseTo(1.851852, 6);
    expect(verdict(design(16, { stream: 4 }))).toBe('INFEASIBLE');
    expect(verdict(design(16, { stream: 16 }))).toBe('FEASIBLE');
  });

  it('adds nothing to a design without a batch, or with an empty one', () => {
    expect(share(design(1, { workload: { batch: undefined } }))).toBeUndefined();
    expect(share(design(1, { workload: { batch: { ...BATCH, records: 0 } } }))).toBeUndefined();
  });
});

it('a message that is a file of records takes its worker as long as its records', () => {
  const doc = design(8, { workload: { batch: { ...BATCH, recordsPerFile: 2000 } } });
  doc.edges.find((e) => e.id === 'files__buffer')!.batchUnit = 'file';
  doc.edges.find((e) => e.id === 'buffer__loader')!.callsPerRequest = 2000;
  const { nodes, queues } = run(doc).regimes.baseline;
  expect(queues['buffer']!.drainRateMps).toBeCloseTo(3800 / 2000, 9);
  expect(nodes['loader']!.offered.writeRps).toBeCloseTo(3703.7037, 3);
  expect(share(doc)).toBeCloseTo(0.925926, 6);
});
