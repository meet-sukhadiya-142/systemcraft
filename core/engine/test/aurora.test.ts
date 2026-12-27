import type { ArchitectureDoc, NodeSpec, ScenarioSpec } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { bundles, i1, node, run, valid } from './helpers.js';

// A§5.6 · an Aurora cluster is one writer and the readers somebody chose, on shared storage (errata 2026-12-27). It has
// no single-AZ, standby or three-instance option: those are RDS deployments.

function design(
  config: Record<string, unknown> = {},
  variant = 'rdbms.aurora',
  tier = 'aurora.r6g.large',
): ArchitectureDoc {
  const doc = i1();
  Object.assign(node(doc, 'db'), { variant, tier, config } satisfies Partial<NodeSpec>);
  return { ...doc, constraints: { ...doc.constraints, monthlyBudgetUsd: 1e6 } };
}
const bill = (doc: ArchitectureDoc) => {
  const { cost } = run(doc);
  if (cost.status !== 'AVAILABLE') throw new Error('no cost');
  return cost.lines
    .filter((l) => l.nodeId === 'db')
    .map((l) => [l.quantity, Math.round(l.microUsd / 1e4) / 100]);
};
/** r6g.large, I/O-Optimized, 730 hours. */
const SERVER = [730, 246.74];

describe('Aurora', () => {
  it.each(['rdbms.aurora', 'rdbms.auroraMysql'] as const)(
    '%s bills one writer and each reader once',
    (variant) => {
      const tier = `${variant.slice(6)}.r6g.large`;
      const servers = (readReplicas: number) =>
        bill(design({ readReplicas, storageGB: 100 }, variant, tier))
          .filter(([hours]) => hours !== 100)
          .reduce((sum, [hours]) => sum + hours!, 0) / 730;
      expect([0, 1, 3].map(servers)).toEqual([1, 2, 4]);
    },
  );

  it('storage is shared, so it is billed once', () => {
    expect(bill(design({ readReplicas: 1 }))).toEqual([SERVER, [100, 22.5], SERVER]);
  });

  it('starts with one reader in another zone, and offers no RDS deployment', () => {
    for (const id of ['rdbms.aurora', 'rdbms.auroraMysql']) {
      const variant = bundles.catalog.variants.find((v) => v.id === id)!;
      expect(variant.defaults).toMatchObject({ readReplicas: 1 });
      expect(variant.defaults).not.toHaveProperty('deployment');
      expect(variant.configSchema['properties']).not.toHaveProperty('deployment');
    }
    expect(bill(design())).toEqual(bill(design({ readReplicas: 1 })));
  });

  it.each([
    [{ deployment: 'multiAzCluster' }, 1],
    [{ deployment: 'multiAzCluster', readReplicas: 0 }, 1],
    [{ deployment: 'multiAzInstance', readReplicas: 0 }, 1],
    [{ deployment: 'multiAzCluster', readReplicas: 2 }, 2],
    [{ deployment: 'singleAz' }, 0],
    [{ deployment: 'singleAz', readReplicas: 2 }, 2],
  ])('a design saved with %j still opens, as a writer and %d readers', (config, readReplicas) => {
    const [old, now] = [design(config), design({ readReplicas })];
    expect(run(old).inputHash).toBe(run(now).inputHash);
    expect(bill(old)).toEqual(bill(now));
  });

  describe('when something fails', () => {
    const after = (readReplicas: number, patch: Record<string, unknown>) => {
      const scenario = { kind: 'whatif', patch } as unknown as ScenarioSpec;
      const result = valid(evaluate({ doc: design({ readReplicas }), scenario }, bundles));
      const { rho, utilisation } = result.regimes.baseline.nodes['db']!;
      return { rho, utilisation, says: result.issues.map((i) => i.message).join(' ') };
    };
    const primary = { op: 'primary_failure', nodeId: 'db' };

    it('a reader takes over from the writer; without one writes stop', () => {
      expect(after(1, primary).rho).not.toBe('unbounded');
      expect(after(1, primary).says).toContain('promoted');
      expect(after(0, primary)).toMatchObject({ rho: 'unbounded' });
    });

    it('losing a zone leaves the servers of the other one', () => {
      expect(after(1, { op: 'az_loss' }).rho).not.toBe('unbounded');
      expect(after(0, { op: 'az_loss' }).rho).toBe('unbounded');
      // Of four servers in two zones, two are left: one writes, one reads.
      expect(after(3, { op: 'az_loss' }).says).toContain('1 of 3 readers');
    });
  });

  it('PostgreSQL and MySQL on RDS keep their deployments and their price', () => {
    const { cost } = run(i1());
    expect(cost.status === 'AVAILABLE' && cost.totalMicroUsd).toBe(3341340879);
  });
});
