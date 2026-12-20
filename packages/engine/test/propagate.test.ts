import { describe, expect, it } from 'vitest';
import { expectedAttempts } from '../src/resolve/resolve.js';
import { scheduleOf, SECONDS_PER_MONTH } from '../src/regimes/regimes.js';
import { edgeFlow, flowsOf, i1Doc } from './support.js';

// E1-D1-05, A§8.4: seeding, routing defaults, transfer functions, calls, attempts, and the regime set.

describe('propagate', () => {
  it('S-I1 baseline: 1,000 RPS at the gateway, 250 per app task, 800 lookups, 200 fills, 200 + 200 at the database', () => {
    const run = flowsOf(i1Doc());
    const offered = (id: string) => run.flows.offered.get(id);
    expect(offered('gw')).toEqual({ read: 800, write: 200, bytesPerSec: 1000 * 2 * 1024 });
    const app = offered('app');
    expect(((app?.read ?? 0) + (app?.write ?? 0)) / 4).toBe(250);
    expect(offered('cache')).toMatchObject({ read: 800, write: 0 });
    expect(run.flows.misses.get('cache')).toBe(200);
    expect(edgeFlow(run, 'cache__db')).toMatchObject({ read: 200, write: 0 });
    expect(edgeFlow(run, 'app__db')).toMatchObject({ read: 0, write: 200 });
    expect(offered('db')).toMatchObject({ read: 200, write: 200 });
  });

  it('expected attempts with p = 0.1 and n = 2 is 1 + 0.1 + 0.01 = 1.11, computed with a loop', () => {
    expect(expectedAttempts({ maxRetries: 2, failureRate: 0.1 })).toBeCloseTo(1.11, 15);
    expect(expectedAttempts(undefined)).toBe(1);
  });

  it('retries and calls per request multiply the flow on a sync edge', () => {
    const doc = i1Doc();
    doc.edges = doc.edges.map((edge) =>
      edge.id === 'app__db'
        ? { ...edge, callsPerRequest: 2, retry: { maxRetries: 2, failureRate: 0.1 } }
        : edge,
    );
    expect(edgeFlow(flowsOf(doc), 'app__db')?.write).toBeCloseTo(200 * 2 * 1.11, 9);
  });

  it('a write fans out to every store; a read splits across read edges', () => {
    const fanned = i1Doc();
    fanned.nodes.push({
      id: 'db2',
      type: 'rdbms',
      variant: 'rdbms.postgres',
      label: 'Replica DB',
      tier: 'sql.small',
      config: { deployment: 'singleAz' },
    });
    fanned.edges.push({
      id: 'app__db2',
      source: 'app',
      target: 'db2',
      mode: 'sync',
      carries: 'writes',
    });
    const fan = flowsOf(fanned);
    expect([edgeFlow(fan, 'app__db')?.write, edgeFlow(fan, 'app__db2')?.write]).toEqual([200, 200]);

    const split = i1Doc();
    split.nodes.push({
      id: 'app2',
      type: 'compute',
      variant: 'compute.fargate',
      label: 'App 2',
      tier: 'compute.medium',
      config: { replicas: 4 },
    });
    split.edges.push({
      id: 'lb__app2',
      source: 'lb',
      target: 'app2',
      mode: 'sync',
      carries: 'both',
    });
    const halves = flowsOf(split);
    expect([edgeFlow(halves, 'lb__app')?.read, edgeFlow(halves, 'lb__app2')?.read]).toEqual([
      400, 400,
    ]);
  });

  it('a CDN sends reads × (1 − 0.6 × 0.9) to its origin and passes writes', () => {
    const doc = i1Doc();
    doc.nodes.push({ id: 'cdn', type: 'cdn', variant: 'cdn.cloudfront', label: 'CDN', config: {} });
    doc.edges = doc.edges.filter((edge) => edge.id !== 'client__gw');
    doc.edges.push(
      { id: 'client__cdn', source: 'client', target: 'cdn', mode: 'sync', carries: 'both' },
      { id: 'cdn__gw', source: 'cdn', target: 'gw', mode: 'sync', carries: 'both' },
    );
    const origin = edgeFlow(flowsOf(doc), 'cdn__gw');
    expect(origin?.read).toBeCloseTo(800 * 0.46, 9);
    expect(origin?.write).toBe(200);
  });

  it('normalises request-client shares and seeds reads and writes by the read share', () => {
    const doc = i1Doc();
    doc.nodes.push({
      id: 'mobile',
      type: 'client',
      variant: 'client.web',
      label: 'Mobile',
      config: { share: 0.375 },
    });
    doc.nodes = doc.nodes.map((node) =>
      node.id === 'client' ? { ...node, config: { share: 0.125 } } : node,
    );
    doc.edges.push({
      id: 'mobile__gw',
      source: 'mobile',
      target: 'gw',
      mode: 'sync',
      carries: 'both',
    });
    const run = flowsOf(doc);
    expect(edgeFlow(run, 'client__gw')).toMatchObject({ read: 200, write: 50 });
    expect(edgeFlow(run, 'mobile__gw')).toMatchObject({ read: 600, write: 150 });
    expect(run.flows.offered.get('gw')).toMatchObject({ read: 800, write: 200 });
  });

  it('propagates a regime at its own entry rate: the 3× peak gives 3,000 RPS at the gateway', () => {
    const peak = flowsOf(i1Doc(), undefined, 3000);
    expect(peak.flows.entry).toEqual({ offered: 3000, admitted: 3000, shed: 0 });
    expect(peak.flows.offered.get('db')).toMatchObject({ read: 600, write: 600 });
  });
});

describe('regimes', () => {
  it('adds a peak regime at m_p × R₀ with evenly spaced peak intervals (A§8.4 clock model)', () => {
    const doc = i1Doc();
    doc.workload.peak = { multiplier: 3, durationSec: 900, perMonth: 8 };
    const schedule = scheduleOf(doc.workload, undefined);
    expect(schedule.regimes).toEqual([
      { regime: 'baseline', entryRps: 1000 },
      { regime: 'peak', entryRps: 3000 },
    ]);
    expect(schedule.peakEverySec).toBe(328_500);
    expect(schedule.intervals).toHaveLength(16);
    expect(schedule.intervals[0]).toEqual({ startSec: 0, endSec: 900, regime: 'peak' });
    const total = schedule.intervals.reduce(
      (sum, interval) => sum + interval.endSec - interval.startSec,
      0,
    );
    expect(total).toBe(SECONDS_PER_MONTH);
  });

  it('a sustained surge multiplies the baseline and is identity at 1×', () => {
    const { workload } = i1Doc();
    expect(
      scheduleOf(workload, { kind: 'surge', multiplier: 3, mode: 'sustained' }).regimes,
    ).toEqual([{ regime: 'baseline', entryRps: 3000 }]);
    expect(scheduleOf(workload, { kind: 'surge', multiplier: 1, mode: 'sustained' })).toEqual(
      scheduleOf(workload, undefined),
    );
  });
});
