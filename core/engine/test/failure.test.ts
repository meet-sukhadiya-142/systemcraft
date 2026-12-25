import type { ArchitectureDoc, EngineInput, WhatIfPatch } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { canonicalise, evaluate, inputHashOf, validate } from '../src/index.js';
import { bundles, i1, node, run, valid } from './helpers.js';

// The five failure tests (SCN-08, A§9.4, product case 48). Expected values are hand calculations on I1.

type Surge = Extract<NonNullable<EngineInput['scenario']>, { kind: 'surge' }>;
const x3: Surge = { kind: 'surge', multiplier: 3, mode: 'sustained' };

const fail = (patch: WhatIfPatch, doc: ArchitectureDoc = i1(), surge?: Surge) =>
  valid(
    evaluate({ doc, scenario: { kind: 'whatif', patch, ...(surge ? { surge } : {}) } }, bundles),
  );
const on = (op: Exclude<WhatIfPatch['op'], 'az_loss'>, nodeId: string): WhatIfPatch => ({
  op,
  nodeId,
});
const at = (result: ReturnType<typeof run>, id: string) => {
  const metrics = result.regimes.baseline?.nodes[id];
  if (!metrics) throw new Error(`no metrics for ${id}`);
  return metrics;
};
const operational = (result: ReturnType<typeof run>) =>
  result.verdict.checks.filter((c) => c.check !== 'budget').map((c) => c.status);
const withDb = (config: Record<string, unknown>) => {
  const doc = i1();
  Object.assign(node(doc, 'db').config, config);
  return doc;
};
const errorsOf = (doc: ArchitectureDoc, patch: WhatIfPatch) =>
  validate({ doc, scenario: { kind: 'whatif', patch } }, bundles).filter(
    (i) => i.severity === 'error',
  );

describe('lose one instance', () => {
  it('48 leaves three of four I1 tasks at 66.67% and bills all four', () => {
    const before = run(i1());
    const after = fail(on('replicas_minus_one', 'app'));
    expect(at(after, 'app').capacity['cpu']).toBe(1500);
    expect(at(after, 'app').rho).toBeCloseTo(2 / 3, 10);
    expect(at(after, 'app').effectiveReplicas).toBe(3);
    expect(after.cost).toEqual(before.cost);
    expect(operational(after)).toEqual(['PASS', 'PASS']);
  });

  it('stops a loaded singleton without dividing by zero', () => {
    const doc = i1();
    node(doc, 'app').config['replicas'] = 1;
    const after = fail(on('replicas_minus_one', 'app'), doc);
    expect(at(after, 'app').rho).toBe('unbounded');
    expect(at(after, 'app').health).toBe('critical');
    expect(after.regimes.baseline?.latency.e2eMs).toBe('unstable');
    expect(after.ceilings.breaksAtRps).toBe(0);
    expect(operational(after)).toEqual(['FAIL', 'FAIL']);
    expect(after.cost).toEqual(run(doc).cost);
  });

  it('slows the queue a lost worker drains instead of failing the worker', () => {
    const doc = i1();
    doc.nodes.push(
      { id: 'jobs', type: 'queue', variant: 'queue.sqs', label: 'Jobs', config: {} },
      {
        id: 'worker',
        type: 'worker',
        variant: 'worker.fargate',
        label: 'Worker',
        config: { replicas: 1 },
      },
    );
    const edge = (source: string, target: string, mode: 'sync' | 'async') =>
      ({ id: `${source}__${target}`, source, target, mode, carries: 'writes' }) as const;
    doc.edges.push(edge('app', 'jobs', 'async'), edge('jobs', 'worker', 'async'));
    const after = fail(on('replicas_minus_one', 'worker'), doc);
    expect(at(after, 'worker').health).toBe('idle');
    expect(at(after, 'jobs').rho).toBe('unbounded');
    expect(operational(after)).toContain('FAIL');
  });
});

describe('cold cache', () => {
  it('48 sends 840 operations/s to PostgreSQL, 168% of its capacity', () => {
    const after = fail(on('cold_cache', 'cache'));
    const db = at(after, 'db');
    expect(db.offered.readRps + db.offered.writeRps).toBeCloseTo(840, 9);
    expect(db.rho).toBeCloseTo(1.68, 10);
  });

  it('keeps a hit ratio that is already lower', () => {
    const doc = i1();
    node(doc, 'cache').config['hitRatio'] = 0.1;
    expect(at(fail(on('cold_cache', 'cache'), doc), 'db')).toEqual(at(run(doc), 'db'));
  });
});

describe('primary failure', () => {
  it('48 stops a single-AZ primary, with or without read replicas', () => {
    const after = fail(on('primary_failure', 'db'));
    expect(at(after, 'db').rho).toBe('unbounded');
    expect(after.regimes.baseline?.latency.writeMs).toBe('unstable');
    expect(after.issues).toContainEqual(
      expect.objectContaining({ code: 'I_FAILURE_EFFECT', nodeId: 'db' }),
    );

    const replicas = fail(on('primary_failure', 'db'), withDb({ readReplicas: 2 }));
    expect(replicas.regimes.baseline?.latency.writeMs).toBe('unstable');
    // The replicas still answer reads; they are not promoted.
    expect(replicas.regimes.baseline?.latency.readMs).not.toBe('unstable');
  });

  it('48 keeps the writer capacity of a Multi-AZ standby', () => {
    const doc = withDb({ deployment: 'multiAzInstance' });
    expect(at(fail(on('primary_failure', 'db'), doc), 'db')).toEqual(at(run(doc), 'db'));
  });

  it('takes a promoted reader out of the read pool', () => {
    const doc = withDb({ deployment: 'multiAzCluster' });
    const before = at(run(doc), 'db');
    const after = at(fail(on('primary_failure', 'db'), doc), 'db');
    expect(after.capacity['cpu']).toBe(before.capacity['cpu']);
    expect(after.capacity['replica']).toBe((before.capacity['replica'] ?? 0) / 2);
  });
});

describe('dependency slowdown', () => {
  it('48 turns a 5 ms dependency into 25 ms and leaves its quota alone', () => {
    const doc = i1();
    doc.nodes.push({
      id: 'pay',
      type: 'nosql',
      variant: 'nosql.dynamodb',
      label: 'Payments table',
      config: {},
    });
    doc.edges.push({
      id: 'app__pay',
      source: 'app',
      target: 'pay',
      mode: 'sync',
      carries: 'writes',
    } as ArchitectureDoc['edges'][number]);
    const before = at(run(doc), 'pay');
    const after = at(fail(on('dependency_slowdown', 'pay'), doc), 'pay');
    expect(before.latencyMs.write).toBe(5);
    expect(after.latencyMs.write).toBe(25);
    expect(after.rho).toBe(before.rho);
  });

  it('adds four times the unloaded latency of a store, not of its queue wait', () => {
    const before = at(run(i1()), 'db');
    const after = at(fail(on('dependency_slowdown', 'db')), 'db');
    const idle = i1();
    idle.workload.rps = 0.000001;
    const unloaded = at(run(idle), 'db').latencyMs.write as number;
    expect(after.latencyMs.write).toBeCloseTo((before.latencyMs.write as number) + 4 * unloaded, 6);
    expect(after.waitMs).toBe(before.waitMs);
    expect(after.rho).toBe(before.rho);
  });
});

describe('zone loss', () => {
  it('48 leaves two I1 tasks at 100% and loses the single-AZ primary', () => {
    const before = run(i1());
    const after = fail({ op: 'az_loss' });
    expect(at(after, 'app').capacity['cpu']).toBe(1000);
    expect(at(after, 'app').rho).toBe(1);
    expect(at(after, 'db').rho).toBe('unbounded');
    expect(at(after, 'cache').capacity).toEqual(at(before, 'cache').capacity);
    expect(at(after, 'gw').capacity).toEqual(at(before, 'gw').capacity);
    expect(after.cost).toEqual(before.cost);
    const effects = after.issues.filter((i) => i.code === 'I_FAILURE_EFFECT');
    expect(effects.map((i) => i.nodeId)).toEqual([undefined, 'app', 'cache', 'db']);
  });

  it('48 loses the fullest of three zones and promotes a Multi-AZ standby', () => {
    const doc = withDb({ deployment: 'multiAzInstance' });
    doc.settings.availabilityZones = 3;
    const after = fail({ op: 'az_loss' }, doc);
    // 4 − ⌈4 ÷ 3⌉ = 2.
    expect(at(after, 'app').effectiveReplicas).toBe(2);
    // The promoted standby serves as before; only the open client connections follow the surviving tasks (D-47).
    const { utilisation: afterUtil, ...afterDb } = at(after, 'db');
    const { utilisation: beforeUtil, ...beforeDb } = at(run(doc), 'db');
    expect(afterDb).toEqual(beforeDb);
    expect(afterUtil['cpu']).toBe(beforeUtil['cpu']);
    expect(afterUtil['connections']).toBeLessThan(beforeUtil['connections'] as number);
  });

  it('removes the zone after an autoscaled pool has sized itself, and adds nothing back', () => {
    const doc = i1();
    node(doc, 'app').policies = { autoscaling: { min: 2, max: 10, target: 0.7 } };
    const before = run(doc);
    const after = fail({ op: 'az_loss' }, doc);
    const sized = at(before, 'app').effectiveReplicas as number;
    expect(at(after, 'app').effectiveReplicas).toBe(sized - Math.ceil(sized / 2));
    expect(after.cost).toEqual(before.cost);
  });

  it('loses a cache whose shards have no second copy', () => {
    const doc = i1();
    node(doc, 'cache').config['replicasPerShard'] = 0;
    expect(at(fail({ op: 'az_loss' }, doc), 'cache').rho).toBe('unbounded');
  });
});

describe('what a failure test is measured against', () => {
  it('49 applies the active surge once', () => {
    const after = fail(on('replicas_minus_one', 'app'), i1(), x3);
    expect(after.regimes.baseline?.entryRps.offered).toBe(3000);
    expect(at(after, 'app').rho).toBe(2);
    expect(after.cost).toEqual(valid(evaluate({ doc: i1(), scenario: x3 }, bundles)).cost);
  });

  it('hashes the fault and the surge, and treats a nested 1× as no surge', () => {
    const hash = (scenario?: EngineInput['scenario']) =>
      inputHashOf(canonicalise(i1(), scenario, bundles), bundles);
    const patch = on('cold_cache', 'cache');
    const plain = hash({ kind: 'whatif', patch });
    expect(new Set([hash(), plain, hash({ kind: 'whatif', patch, surge: x3 })]).size).toBe(3);
    const once: Surge = { ...x3, multiplier: 1 };
    expect(hash({ kind: 'whatif', patch, surge: once })).toBe(plain);
    expect(fail(patch, i1(), once).inputHash).toBe(plain);
  });

  it.each<[string, WhatIfPatch, string]>([
    ['a missing component', on('cold_cache', 'nope'), '/scenario/patch/nodeId'],
    ['an autoscaled or non-pool target', on('replicas_minus_one', 'db'), '/scenario/patch/op'],
    ['a cache asked to lose a primary', on('primary_failure', 'cache'), '/scenario/patch/op'],
    ['a slowed load balancer', on('dependency_slowdown', 'lb'), '/scenario/patch/op'],
  ])('49 rejects %s on the scenario field', (_, patch, field) => {
    expect(errorsOf(i1(), patch)).toEqual([expect.objectContaining({ field })]);
    expect(evaluate({ doc: i1(), scenario: { kind: 'whatif', patch } }, bundles).valid).toBe(false);
  });

  it('49 rejects an idle or autoscaled target', () => {
    const idle = i1();
    idle.workload.rps = 0;
    expect(errorsOf(idle, on('replicas_minus_one', 'app'))).toEqual([
      expect.objectContaining({ field: '/scenario/patch/nodeId' }),
    ]);
    const scaled = i1();
    node(scaled, 'app').policies = { autoscaling: { min: 2, max: 10, target: 0.7 } };
    expect(errorsOf(scaled, on('replicas_minus_one', 'app'))).toHaveLength(1);
  });
});
