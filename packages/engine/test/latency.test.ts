import { describe, expect, it } from 'vitest';
import { evaluate, erlangWait } from '../src/index.js';
import { bundles, i1Doc, valid } from './support.js';

// A§8.8 latency, the core of E1-D2-04 carried on Day 1 so a stored run never reports an invented latency.

describe('Erlang C', () => {
  it('check value c = 4, S = 20 ms, λ = 150/s → a = 3, ρ = 0.75, W_q = 10.19 ms', () => {
    const queue = erlangWait(4, [150], [20]);
    expect(queue.rho).toBe(0.75);
    expect(queue.waitMs).toBeCloseTo(10.19, 2);
  });

  it('is unstable at ρ ≥ 1 and waits 0 with no arrivals', () => {
    expect(erlangWait(2, [600], [4]).waitMs).toBe('unstable');
    expect(erlangWait(2, [0], [4])).toEqual({ rho: 0, waitMs: 0 });
  });
});

describe('I1 latency (A§8.12)', () => {
  const { nodes, latency } = valid(evaluate({ doc: i1Doc() }, bundles)).regimes.baseline;

  it('nodes: App 21.3333, Redis 1.0014, PostgreSQL 12.1111 ms for reads and writes', () => {
    expect(nodes.app?.latencyMs.read).toBeCloseTo(21.3333, 4);
    expect(nodes.cache?.latencyMs.read).toBeCloseTo(1.0014, 4);
    expect(nodes.db?.latencyMs).toMatchObject({
      read: expect.closeTo(12.1111, 4),
      write: expect.closeTo(12.1111, 4),
    });
    expect(nodes.db?.waitMs).toBe(7.111111111111114);
    expect(nodes.gw?.latencyMs.read).toBe(5);
    expect(nodes.lb?.latencyMs.read).toBe(1);
  });

  it('paths: read:miss 40.4458 (critical), read:hit 28.3347, write 39.4444; hit-weighted 31.3625; confidence medium', () => {
    const byId = Object.fromEntries(latency.paths.map((path) => [path.pathId, path]));
    expect(byId['read:miss']).toMatchObject({
      nodeIds: ['gw', 'lb', 'app', 'cache', 'db'],
      edgeIds: ['gw__lb', 'lb__app', 'app__cache', 'cache__db'],
      active: true,
    });
    expect(byId['read:miss']?.totalMs).toBeCloseTo(40.4458, 4);
    expect(byId['read:hit']?.totalMs).toBeCloseTo(28.3347, 4);
    expect(byId['read:hit']?.nodeIds).toEqual(['gw', 'lb', 'app', 'cache']);
    expect(byId.write?.totalMs).toBeCloseTo(39.4444, 4);
    expect(byId.write?.nodeIds).toEqual(['gw', 'lb', 'app', 'db']);
    expect(latency).toMatchObject({
      criticalPathId: 'read:miss',
      criticalPath: ['gw', 'lb', 'app', 'cache', 'db'],
      confidence: 'medium',
    });
    expect(latency.e2eMs).toBe(byId['read:miss']?.totalMs);
    expect(latency.hitWeightedMs).toBeCloseTo(31.3625, 4);
    const write = byId.write?.totalMs;
    const miss = byId['read:miss']?.totalMs;
    expect(typeof write === 'number' && typeof miss === 'number' ? miss - write : null).toBeCloseTo(
      1.0014,
      4,
    );
  });

  it('an idle chart-tier node shows exactly its chart latency', () => {
    const doc = i1Doc();
    doc.workload.rps = 0;
    const idle = valid(evaluate({ doc }, bundles)).regimes.baseline;
    expect(idle.nodes.app?.latencyMs.read).toBe(20);
    expect(idle.nodes.db?.latencyMs.read).toBe(5);
    expect(idle.nodes.cache?.latencyMs.read).toBe(1);
    expect(idle.latency).toMatchObject({
      e2eMs: 0,
      criticalPathId: null,
      paths: expect.any(Array),
    });
  });

  it('with 100% hits read:miss is present but inactive, and the read class is the hit path', () => {
    const doc = i1Doc();
    doc.nodes.find((node) => node.id === 'cache')!.config.hitRatio = 1;
    const { latency: hits } = valid(evaluate({ doc }, bundles)).regimes.baseline;
    expect(hits.paths.find((path) => path.pathId === 'read:miss')?.active).toBe(false);
    expect(hits.paths.find((path) => path.pathId === 'read:hit')?.active).toBe(true);
  });

  it('a write-dominant graph keeps write critical', () => {
    const doc = i1Doc();
    doc.nodes.find((node) => node.id === 'cache')!.config.hitRatio = 1;
    expect(valid(evaluate({ doc }, bundles)).regimes.baseline.latency.criticalPathId).toBe('write');
  });

  it('a saturated app pool makes every path through it unstable (I1 at 3×)', () => {
    const surged = valid(
      evaluate(
        { doc: i1Doc(), scenario: { kind: 'surge', multiplier: 3, mode: 'sustained' } },
        bundles,
      ),
    ).regimes.baseline;
    expect(surged.nodes.app).toMatchObject({
      rho: 1.5,
      health: 'critical',
      latencyMs: { read: 'unstable', write: 'unstable' },
    });
    expect(surged.latency.e2eMs).toBe('unstable');
    expect(surged.latency.confidence).toBe('low');
  });
});
