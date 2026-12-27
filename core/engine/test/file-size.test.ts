import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, run } from './helpers.js';

// A§8.9 · data that leaves AWS is billed at the size of the connection it leaves by.

const GIB_KB = 1048576;
const MONTH = 2628000;
type Link = [source: string, target: string, carries: 'reads' | 'both', more?: Partial<EdgeSpec>];

function design(parts: Record<string, string>, links: Link[]): ArchitectureDoc {
  const nodes = Object.entries(parts).map(([id, variant]) => {
    const found = bundles.catalog.variants.find((v) => v.id === variant)!;
    return {
      id,
      type: found.family,
      variant,
      label: id,
      config: {},
      ...(found.defaultTier === undefined ? {} : { tier: found.defaultTier }),
    };
  });
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Files',
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'x',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    nodes,
    edges: links.map(([source, target, carries, more]) => ({
      id: `${source}__${target}`,
      source,
      target,
      mode: 'sync',
      carries,
      ...more,
    })),
    workload: { rps: 100, readShare: 1, payloadKB: 2 },
    constraints: { monthlyBudgetUsd: 1e6, maxLatencyMs: 5000, feasibilityMode: 'no_critical' },
    layout: {},
  } as unknown as ArchitectureDoc;
}
const line = (doc: ArchitectureDoc, nodeId: string, item: string) => {
  const { cost } = run(doc);
  if (cost.status !== 'AVAILABLE') throw new Error('no cost');
  return cost.lines.find((l) => l.nodeId === nodeId && l.item === item);
};
const gb = (rps: number, kb: number) => (rps * kb * MONTH) / GIB_KB;

describe('the size of a file', () => {
  const cdn = (more?: Partial<EdgeSpec>) =>
    design({ web: 'client.web', cdn: 'cdn.cloudfront', s3: 'objectStorage.s3' }, [
      ['web', 'cdn', 'reads', more],
      ['cdn', 's3', 'reads'],
    ]);

  it.each([2, 20, 80])(
    'a CDN bills %i KB files as such, and its requests the same',
    (payloadKB) => {
      const doc = cdn({ payloadKB });
      expect(line(doc, 'cdn', 'Data transfer out')?.quantity).toBeCloseTo(gb(100, payloadKB), 6);
      expect(line(doc, 'cdn', 'Requests')?.microUsd).toBe(line(cdn(), 'cdn', 'Requests')?.microUsd);
      // What goes through the CDN is not billed as internet egress as well.
      expect(line(doc, 'web', 'Internet egress')).toBeUndefined();
    },
  );

  it('a connection without a size of its own has that of the workload', () => {
    expect(line(cdn(), 'cdn', 'Data transfer out')?.quantity).toBeCloseTo(gb(100, 2), 6);
  });

  it('files and pages side by side each have their own size', () => {
    const doc = design(
      {
        web: 'client.web',
        cdn: 'cdn.cloudfront',
        s3: 'objectStorage.s3',
        lb: 'loadBalancer.alb',
        app: 'compute.fargate',
        db: 'rdbms.postgres',
      },
      [
        ['web', 'cdn', 'reads', { payloadKB: 80 }],
        ['cdn', 's3', 'reads'],
        ['web', 'lb', 'reads'],
        ['lb', 'app', 'reads'],
        ['app', 'db', 'reads'],
      ],
    );
    expect(line(doc, 'cdn', 'Data transfer out')?.quantity).toBeCloseTo(gb(50, 80), 6);
    expect(line(doc, 'web', 'Internet egress')?.quantity).toBeCloseTo(gb(50, 2), 6);
  });

  it('without a CDN the internet egress has the size of the files', () => {
    const doc = design(
      { web: 'client.web', lb: 'loadBalancer.alb', app: 'compute.fargate', s3: 'objectStorage.s3' },
      [
        ['web', 'lb', 'reads', { payloadKB: 80 }],
        ['lb', 'app', 'reads'],
        ['app', 's3', 'reads'],
      ],
    );
    expect(line(doc, 'web', 'Internet egress')?.quantity).toBeCloseTo(gb(100, 80), 6);
  });
});
