import { describe, expect, it } from 'vitest';
import type { ArchitectureDoc, Bundles, VariantDef } from '@systemcraft/domain';
import { capacityOf, rhoOf, type NodeCapacity } from '../src/capacity/capacity.js';
import { classify, ratioValue } from '../src/capacity/health.js';
import { bundles, flowsOf, i1Doc } from './support.js';

// E1-D1-06, A§8.7: utilisation per dimension, the binding dimension and unrounded health classification.

function capacities(doc: ArchitectureDoc, using: Bundles = bundles): Map<string, NodeCapacity> {
  const { graph, flows } = flowsOf(doc, using);
  return capacityOf(graph, flows);
}

function summary(capacity: NodeCapacity | undefined) {
  if (capacity === undefined) {
    return undefined;
  }
  return {
    rho: rhoOf(capacity),
    binding: capacity.binding?.name,
    health: capacity.health,
    capacity:
      capacity.reportedCapacity ??
      Object.fromEntries(
        capacity.dimensions.map((dimension) => [dimension.name, dimension.capacity]),
      ),
  };
}

describe('capacity and health', () => {
  it('I1: PostgreSQL 0.80 Warning (cpu, 400 ÷ 500), App 0.50 Healthy, ALB lb.medium 0.20 Healthy, gateway 0.10', () => {
    const nodes = capacities(i1Doc());
    expect(summary(nodes.get('db'))).toEqual({
      rho: 0.8,
      binding: 'cpu',
      health: 'warning',
      capacity: { readsPerSec: 500, writesPerSec: 500 },
    });
    expect(summary(nodes.get('app'))).toEqual({
      rho: 0.5,
      binding: 'cpu',
      health: 'healthy',
      capacity: { cpu: 2000 },
    });
    expect(summary(nodes.get('lb'))).toMatchObject({ rho: 0.2, binding: 'rps', health: 'healthy' });
    expect(summary(nodes.get('gw'))).toMatchObject({
      rho: 0.1,
      binding: 'quotaRps',
      health: 'healthy',
    });
    expect(summary(nodes.get('cache'))).toMatchObject({
      rho: 0.04,
      binding: 'ops',
      health: 'healthy',
    });
    expect(summary(nodes.get('client'))).toMatchObject({
      rho: 'not_applicable',
      health: 'elastic',
    });
  });

  it('counts Redis operations as 800 lookups + 200 fills + 200 invalidations = 1,200 per second', () => {
    expect(capacities(i1Doc()).get('cache')?.opsPerSec).toBe(1200);
  });

  it('lb.small at 1,000 RPS is 1.00 Critical', () => {
    const doc = i1Doc();
    doc.nodes = doc.nodes.map((node) => (node.id === 'lb' ? { ...node, tier: 'lb.small' } : node));
    expect(summary(capacities(doc).get('lb'))).toMatchObject({ rho: 1, health: 'critical' });
  });

  it('classifies 69.999%, 70%, 95% and 95.001% as Healthy, Warning, Warning, Critical', () => {
    expect(
      [699.99, 700, 950, 950.01].map((demand) => classify({ demand, capacity: 1000 })),
    ).toEqual(['healthy', 'warning', 'warning', 'critical']);
    expect(classify({ demand: 0, capacity: 1000 })).toBe('idle');
    expect(classify({ demand: 1, capacity: 0 })).toBe('critical');
  });

  it('a burstable vm.t3.micro pool (2 vCPU, 10% baseline): CPU 500 RPS, cpuBaseline 50 RPS, which binds at 40 RPS (0.80)', () => {
    const fargate = bundles.catalog.variants.find((variant) => variant.id === 'compute.fargate');
    if (fargate === undefined) {
      throw new Error('compute.fargate is missing from the catalog');
    }
    const ec2: VariantDef = {
      ...fargate,
      id: 'compute.ec2',
      label: 'EC2',
      defaultTier: 'vm.t3.micro',
    };
    const withEc2: Bundles = {
      ...bundles,
      catalog: {
        ...bundles.catalog,
        variants: [...bundles.catalog.variants, ec2],
        tiers: [
          ...bundles.catalog.tiers,
          {
            id: 'vm.t3.micro',
            variant: 'compute.ec2',
            vcpu: 2,
            memoryGB: 1,
            baselineShare: 0.1,
            priceIds: [],
          },
        ],
      },
    };
    const doc = i1Doc();
    doc.workload.rps = 40;
    doc.nodes = doc.nodes.map((node) =>
      node.id === 'app'
        ? { ...node, variant: 'compute.ec2', tier: 'vm.t3.micro', config: { replicas: 1 } }
        : node,
    );
    const app = summary(capacities(doc, withEc2).get('app'));
    expect(app?.capacity).toEqual({ cpu: 500, cpuBaseline: 50 });
    expect(app).toMatchObject({ binding: 'cpuBaseline', health: 'warning' });
    expect(app?.rho).toBeCloseTo(0.8, 15);
  });

  it('the gateway quota is shared by every API Gateway node of the account', () => {
    const doc = i1Doc();
    doc.nodes.push({
      id: 'gw2',
      type: 'apiGateway',
      variant: 'apiGateway.http',
      label: 'Second API',
      config: {},
    });
    doc.edges.push(
      { id: 'client__gw2', source: 'client', target: 'gw2', mode: 'sync', carries: 'both' },
      { id: 'gw2__lb', source: 'gw2', target: 'lb', mode: 'sync', carries: 'both' },
    );
    const nodes = capacities(doc);
    const quota = (id: string) => {
      const dimension = nodes
        .get(id)
        ?.dimensions.find((candidate) => candidate.name === 'quotaRps');
      return dimension === undefined ? undefined : ratioValue(dimension.ratio);
    };
    expect([quota('gw'), quota('gw2')]).toEqual([0.1, 0.1]);
  });
});
