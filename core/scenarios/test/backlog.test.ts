import type { ArchitectureDoc } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { nodeSizer } from '../src/sizes.js';
import { bundles, i1, noPolicy } from './helpers.js';

// A§9.2 · scaling a worker looks at what waits for it, not only at how busy it is (errata 2026-12-26).

/** Work that `readers` take from one buffer; every message costs a worker what it costs in A§8.6 (500 a second). */
function buffered(
  variant: 'stream.kinesis' | 'queue.sqs',
  rps: number,
  readers: string[],
  peak?: ArchitectureDoc['workload']['peak'],
): ArchitectureDoc {
  const doc = i1();
  const like = (id: string, of: string, config: Record<string, unknown>) => {
    const found = bundles.catalog.variants.find((v) => v.id === of)!;
    return {
      id,
      type: found.family,
      variant: of,
      label: id,
      config,
      ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
    };
  };
  const link = (source: string, target: string, mode: 'sync' | 'async') => ({
    id: `${source}__${target}`,
    source,
    target,
    mode,
    carries: 'writes' as const,
  });
  return {
    ...doc,
    nodes: [
      like('web', 'client.web', {}),
      like('lb', 'loadBalancer.alb', {}),
      like('app', 'compute.fargate', { replicas: 40 }),
      like('buffer', variant, variant === 'queue.sqs' ? {} : { shards: 40 }),
      ...readers.flatMap((r) => [
        like(r, 'worker.fargate', { replicas: 1 }),
        like(`${r}-table`, 'nosql.dynamodb', {}),
      ]),
    ] as ArchitectureDoc['nodes'],
    edges: [
      link('web', 'lb', 'sync'),
      link('lb', 'app', 'sync'),
      link('app', 'buffer', 'async'),
      ...readers.flatMap((r) => [link('buffer', r, 'async'), link(r, `${r}-table`, 'sync')]),
    ],
    workload: { rps, readShare: 0, payloadKB: 1, asyncTargetSec: 300, ...(peak ? { peak } : {}) },
    constraints: { ...doc.constraints, monthlyBudgetUsd: 1e6, maxLatencyMs: 5000 },
    layout: {},
  };
}

describe('scaling a worker behind a buffer', () => {
  const offered = (doc: ArchitectureDoc, id: string) => {
    const sized = nodeSizer({ doc }, id, noPolicy, bundles)?.horizontal();
    if (!sized) throw new Error('no size');
    return { ...sized, buffer: sized.result.regimes.baseline.nodes['buffer']!.rho };
  };

  it.each(['queue.sqs', 'stream.kinesis'] as const)('%s: offers enough to keep up', (variant) => {
    // 5,000 a second: a worker takes 475 for good. Two workers look 95% busy, and take 950.
    const { choice, clears, buffer } = offered(buffered(variant, 5000, ['worker']), 'worker');
    expect([choice.replicas, clears]).toEqual([12, true]);
    expect(buffer).toBeLessThanOrEqual(0.95);
  });

  it('a slow reader beside it changes nothing for the one that is scaled', () => {
    const doc = buffered('stream.kinesis', 5000, ['worker', 'other']);
    expect(offered(doc, 'worker')).toMatchObject({ choice: { replicas: 12 }, clears: true });
  });

  it('a burst may wait in the queue as long as it is worked off in time', () => {
    const peak = { multiplier: 3, durationSec: 60, perMonth: 10 };
    const short = offered(buffered('queue.sqs', 1000, ['worker'], peak), 'worker');
    const long = offered(
      buffered('queue.sqs', 1000, ['worker'], { ...peak, durationSec: 1800 }),
      'worker',
    );
    expect(short.choice.replicas).toBe(3);
    expect(long.choice.replicas).toBeGreaterThan(3);
  });
});
