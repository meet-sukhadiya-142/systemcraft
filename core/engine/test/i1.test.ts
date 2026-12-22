import { validResultSchema } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { explain } from '../src/index.js';
import { albOnly, i1, node, run } from './helpers.js';

const close = (actual: unknown, expected: number) => {
  expect(typeof actual).toBe('number');
  const a = actual as number;
  if (expected === 0) expect(Math.abs(a)).toBeLessThanOrEqual(1e-9);
  else expect(Math.abs(a - expected) / Math.abs(expected)).toBeLessThanOrEqual(1e-6);
};

describe('I1 golden values (A§8.12.1)', () => {
  const result = run(i1());
  const base = result.regimes.baseline;
  const n = (id: string) => {
    const metrics = base.nodes[id];
    if (!metrics) throw new Error(id);
    return metrics;
  };

  it('parses against the engine result contract', () => {
    expect(validResultSchema.safeParse(result).success).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.resultHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('computes utilisation, binding dimension and health per node', () => {
    close(n('gw').rho, 0.1);
    close(n('lb').rho, 0.2);
    close(n('app').rho, 0.5);
    close(n('cache').rho, 0.04);
    close(n('db').rho, 0.8);
    expect(n('db')).toMatchObject({ binding: 'cpu', health: 'warning' });
    expect(n('app').health).toBe('healthy');
    expect(n('client')).toMatchObject({ rho: 'not_applicable', latencyMs: {} });
    close(n('app').offered.readRps, 800);
    close(n('cache').offered.opsPerSec, 1200);
    close(n('db').offered.readRps, 200);
    close(n('db').offered.writeRps, 200);
    expect(explain(result, '/regimes/baseline/nodes/db/rho')?.expression).toContain(
      '200 ÷ 500 + 200 ÷ 500',
    );
  });

  it('computes node latency and the path witnesses', () => {
    close(n('app').latencyMs.read, 21.333333);
    close(n('cache').latencyMs.read, 1.0013889);
    close(n('db').latencyMs.read, 12.111111);
    const paths = Object.fromEntries(base.latency.paths.map((p) => [p.pathId, p.totalMs]));
    close(paths['read:miss'], 40.445833);
    close(paths['read:hit'], 28.334722);
    close(paths['write'], 39.444444);
    close(base.latency.e2eMs, 40.445833);
    close(base.latency.hitWeightedMs, 31.3625);
    expect(base.latency.criticalPathId).toBe('read:miss');
    expect(base.latency.confidence).toBe('medium');
  });

  it('finds the ceilings', () => {
    expect(result.ceilings).toMatchObject({ breaksAtNodeId: 'db', breaksAtDimension: 'cpu' });
    close(result.ceilings.breaksAtRps, 1187.5);
    close(result.ceilings.systemMaxRps, 1250);
    close(n('app').ceilingEntryRps, 1900);
    close(n('lb').ceilingEntryRps, 4750);
    close(n('gw').ceilingEntryRps, 9500);
  });

  it('prices every line in integer micro-USD', () => {
    expect(result.cost.status).toBe('AVAILABLE');
    if (result.cost.status !== 'AVAILABLE') return;
    const byItem = (nodeId: string, startsWith: string) =>
      result.cost.status === 'AVAILABLE'
        ? result.cost.lines.find((l) => l.nodeId === nodeId && l.item.startsWith(startsWith))
            ?.microUsd
        : undefined;
    expect(byItem('gw', 'Requests')).toBe(2_395_200_000);
    expect(byItem('lb', 'lb.medium')).toBe(45_630_000);
    expect(byItem('lb', 'Public IPv4')).toBe(7_300_000);
    expect(byItem('app', 'compute.medium')).toBe(288_320_000);
    expect(byItem('cache', 'cache.medium')).toBe(184_540_000);
    expect(byItem('db', 'sql.small')).toBe(47_450_000);
    expect(byItem('db', 'Storage')).toBe(12_000_000);
    expect(byItem('client', 'Internet egress')).toBe(360_900_879);
    expect(result.cost.lines.find((l) => l.item === 'Internet egress')?.quantity).toBe(
      4010.009765625,
    );
    expect(result.cost.totalMicroUsd).toBe(3_341_340_879);
    for (const line of result.cost.lines) {
      expect(Number.isSafeInteger(line.microUsd)).toBe(true);
      expect(line.priceRefs.length).toBeGreaterThan(0);
    }
    const gw = result.cost.lines.find((l) => l.nodeId === 'gw');
    expect(gw?.priceRefs).toHaveLength(2);
  });

  it('reaches the verdict: budget fails, throughput and latency pass', () => {
    expect(result.verdict.overall).toBe('INFEASIBLE');
    const status = Object.fromEntries(result.verdict.checks.map((c) => [c.check, c]));
    expect(status['throughput']?.status).toBe('PASS');
    expect(status['latency']?.status).toBe('PASS');
    expect(status['budget']).toMatchObject({
      status: 'FAIL',
      target: 1_500_000_000,
      margin: -1_841_340_879,
    });
  });

  it('explains every numeric node and edge value with a derivation', () => {
    for (const [regime, regimeResult] of Object.entries(result.regimes)) {
      for (const [id, metrics] of Object.entries(regimeResult.nodes)) {
        const prefix = `/regimes/${regime}/nodes/${id}`;
        const leaves: string[] = [`${prefix}/ceilingEntryRps`];
        for (const key of Object.keys(metrics.offered)) leaves.push(`${prefix}/offered/${key}`);
        for (const key of Object.keys(metrics.capacity))
          leaves.push(`${prefix}/capacity/${key}`, `${prefix}/utilisation/${key}`);
        if (typeof metrics.rho === 'number') leaves.push(`${prefix}/rho`);
        for (const key of ['servers', 'serviceMs', 'waitMs'] as const)
          if (metrics[key] !== undefined) leaves.push(`${prefix}/${key}`);
        for (const key of Object.keys(metrics.latencyMs)) leaves.push(`${prefix}/latencyMs/${key}`);
        for (const pointer of leaves) expect(result.derivations[pointer], pointer).toBeDefined();
      }
      for (const id of Object.keys(regimeResult.edges)) {
        expect(result.derivations[`/regimes/${regime}/edges/${id}/readRps`]).toBeDefined();
      }
    }
    expect(result.derivations['/cost/totalMicroUsd']?.value).toBe(3_341_340_879);
    expect(result.derivations['/verdict/overall']?.value).toBe('INFEASIBLE');
  });
});

describe('I1 variants', () => {
  it('ALB-only ingress costs $946.14 at 35.4458 ms', () => {
    const result = run(albOnly());
    expect(result.cost.status === 'AVAILABLE' && result.cost.totalMicroUsd).toBe(946_140_879);
    close(result.regimes.baseline.latency.e2eMs, 35.445833);
  });

  it('Multi-AZ instance doubles the instance and storage lines', () => {
    const doc = i1();
    node(doc, 'db').config['deployment'] = 'multiAzInstance';
    const result = run(doc);
    expect(result.cost.status === 'AVAILABLE' && result.cost.byNode['db']).toBe(118_900_000);
  });

  it('an lb.small at 1000 RPS is critical and fails throughput', () => {
    const doc = i1();
    node(doc, 'lb').tier = 'lb.small';
    const result = run(doc);
    expect(result.regimes.baseline.nodes['lb']?.health).toBe('critical');
    expect(result.verdict.checks.find((c) => c.check === 'throughput')).toMatchObject({
      status: 'FAIL',
      limiting: { nodeId: 'lb' },
      evidencePointer: '/regimes/baseline/nodes/lb/rho',
    });
  });

  it('retries multiply the offered load (p 0.1, 2 retries → 1.11)', () => {
    const doc = i1();
    const edge = doc.edges.find((e) => e.id === 'app__db');
    if (!edge) throw new Error('edge');
    edge.retry = { maxRetries: 2, failureRate: 0.1 };
    const result = run(doc);
    close(result.regimes.baseline.edges['app__db']?.writeRps, 222);
  });

  it('a burstable t3.micro is bounded by its CPU baseline and turns unstable at it', () => {
    const doc = i1();
    Object.assign(node(doc, 'app'), {
      variant: 'compute.ec2',
      type: 'compute',
      tier: 'vm.t3.micro',
      config: { replicas: 1 },
    });
    doc.workload.rps = 40;
    const at40 = run(doc).regimes.baseline.nodes['app'];
    expect(at40?.binding).toBe('cpuBaseline');
    close(at40?.rho, 0.8);
    expect(at40?.latencyMs.read).toBeCloseTo(20.03, 1);
    doc.workload.rps = 50;
    expect(run(doc).regimes.baseline.nodes['app']?.latencyMs.read).toBe('unstable');
  });

  it('a peak adds a regime and its share of the month to request costs', () => {
    const doc = i1();
    doc.workload.peak = { multiplier: 2, durationSec: 3600, perMonth: 30 };
    const result = run(doc);
    expect(Object.keys(result.regimes).sort()).toEqual(['baseline', 'peak']);
    close(result.regimes.peak?.nodes['db']?.rho, 1.6);
    expect(result.regimes.peak?.nodes['db']?.health).toBe('critical');
    expect(result.timeline.entry).toHaveLength(60);
    expect(
      result.verdict.checks.filter((c) => c.check === 'throughput').map((c) => c.status),
    ).toEqual(['PASS', 'FAIL']);
  });
});
