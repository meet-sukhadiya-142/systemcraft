import { describe, expect, it } from 'vitest';
import { ArchitectureDoc, type EdgeSpec, type NodeSpec } from '@systemcraft/domain';
import { validate } from '../src/index.js';
import { bundles, i1Doc } from './support.js';

// E1-D1-04, A§8.3: every V-rule with a failing and a passing document. Errors invalidate; warnings and info never do.

const codes = (doc = i1Doc()) => validate(doc, bundles).map((issue) => issue.code);
const errors = (doc = i1Doc()) =>
  validate(doc, bundles).filter((issue) => issue.severity === 'error');
const node = (
  id: string,
  variant: string,
  config: Record<string, unknown> = {},
  extra: Partial<NodeSpec> = {},
): NodeSpec => ({
  id,
  type: variant.split('.')[0]!,
  variant: variant as NodeSpec['variant'],
  label: id,
  config,
  ...extra,
});
const edge = (source: string, target: string, extra: Partial<EdgeSpec> = {}): EdgeSpec => ({
  id: `${source}__${target}`,
  source,
  target,
  mode: 'sync',
  carries: 'auto',
  ...extra,
});
const withGraph = (nodes: NodeSpec[], edges: EdgeSpec[]) => ({
  ...i1Doc(),
  nodes,
  edges,
  layout: {},
});

describe('validate (V1–V11)', () => {
  it('passes the I1 / B.1 reference design through every rule with zero issues', () => {
    expect(validate(i1Doc(), bundles)).toEqual([]);
  });

  it('V1: unknown variant, wrong type, foreign tier, unknown or out-of-range config', () => {
    const doc = i1Doc();
    doc.nodes.push(node('x', 'compute.lambdaX'));
    expect(codes(doc)).toContain('E_UNKNOWN_VARIANT');
    const typed = i1Doc();
    typed.nodes.find((n) => n.id === 'db')!.type = 'nosql';
    expect(codes(typed)).toContain('E_UNKNOWN_TYPE');
    const tiered = i1Doc();
    tiered.nodes.find((n) => n.id === 'db')!.tier = 'cache.small';
    expect(errors(tiered)).toContainEqual(
      expect.objectContaining({ code: 'E_CONFIG_RANGE', field: '/nodes/5/tier' }),
    );
    const ranged = i1Doc();
    ranged.nodes.find((n) => n.id === 'app')!.config.replicas = 0;
    expect(errors(ranged)).toContainEqual(
      expect.objectContaining({ code: 'E_CONFIG_RANGE', field: '/nodes/3/config/replicas' }),
    );
    const unknown = i1Doc();
    unknown.nodes.find((n) => n.id === 'app')!.config.colour = 'red';
    expect(codes(unknown)).toContain('E_CONFIG_RANGE');
  });

  it('V1 negative control: a payment sink without rateLimitRps fails on that field', () => {
    const doc = withGraph(
      [node('client', 'client.web'), node('app', 'compute.fargate'), node('pay', 'external.api')],
      [edge('client', 'app'), edge('app', 'pay')],
    );
    expect(errors(doc)).toContainEqual(
      expect.objectContaining({ code: 'E_CONFIG_RANGE', field: '/nodes/2/config/rateLimitRps' }),
    );
    doc.nodes[2]!.config = { rateLimitRps: 100 };
    expect(errors(doc)).toEqual([]);
  });

  it('V2: an empty graph or a graph without a source has no entry', () => {
    expect(codes(withGraph([], []))).toEqual(['E_NO_ENTRY']);
    expect(codes(withGraph([node('app', 'compute.fargate')], []))).toContain('E_NO_ENTRY');
  });

  it('V3: dangling, self-loop, duplicate and disallowed pairs; the hint names the allowed modes', () => {
    const base = [
      node('client', 'client.web'),
      node('db', 'rdbms.postgres', { deployment: 'singleAz' }),
    ];
    expect(codes(withGraph(base, [edge('client', 'ghost')]))).toContain('E_DANGLING_EDGE');
    expect(codes(withGraph(base, [{ ...edge('client', 'client'), id: 'loop' }]))).toContain(
      'E_SELF_LOOP',
    );
    const pair = errors(withGraph(base, [edge('client', 'db')]));
    expect(pair).toContainEqual(
      expect.objectContaining({ code: 'E_EDGE_PAIR', edgeId: 'client__db' }),
    );
    const queue = withGraph(
      [
        node('client', 'client.web'),
        node('gw', 'apiGateway.http'),
        node('q', 'queue.sqs'),
        node('w', 'worker.fargate'),
      ],
      [edge('client', 'gw'), edge('gw', 'q', { mode: 'async' }), edge('q', 'w', { mode: 'sync' })],
    );
    expect(errors(queue)).toContainEqual(
      expect.objectContaining({ code: 'E_EDGE_PAIR', hint: 'buffer → compute allows only async' }),
    );
    const twice = i1Doc();
    twice.edges.push({ ...twice.edges[1]!, id: 'gw__lb_2' });
    expect(codes(twice)).toContain('E_DUP_EDGE');
  });

  it('V4: a cycle lists its nodes', () => {
    const doc = withGraph(
      [node('client', 'client.web'), node('a', 'compute.fargate'), node('b', 'compute.fargate')],
      [edge('client', 'a'), edge('a', 'b'), edge('b', 'a')],
    );
    expect(errors(doc)).toContainEqual(
      expect.objectContaining({ code: 'E_CYCLE', message: expect.stringContaining('a, b') }),
    );
  });

  it('V5: an unreachable node is a warning, not an error', () => {
    const doc = i1Doc();
    doc.nodes.push(node('orphan', 'compute.fargate'));
    const issues = validate(doc, bundles);
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'W_UNREACHABLE', severity: 'warning', nodeId: 'orphan' }),
    );
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('V6: a queue with arrivals and no consumer warns; a dead-letter queue does not', () => {
    const nodes = [
      node('client', 'client.web'),
      node('gw', 'apiGateway.http'),
      node('q', 'queue.sqs'),
    ];
    const edges = [edge('client', 'gw'), edge('gw', 'q', { mode: 'async' })];
    expect(codes(withGraph(nodes, edges))).toContain('W_NO_CONSUMER');
    nodes[2] = node('q', 'queue.sqs', { role: 'deadLetter' });
    expect(codes(withGraph(nodes, edges))).not.toContain('W_NO_CONSUMER');
  });

  it('V7: removing B.1’s app → db write edge leaves the cached writes without a write path', () => {
    const doc = i1Doc();
    doc.edges = doc.edges.filter((e) => e.id !== 'app__db');
    expect(errors(doc)).toContainEqual(
      expect.objectContaining({ code: 'E_NO_WRITE_PATH', nodeId: 'cache' }),
    );
  });

  it('V7: a read-only lookup cache needs no write path (errata 2026-12-18)', () => {
    const doc = i1Doc();
    doc.workload.readShare = 1;
    doc.edges = doc.edges.filter((e) => e.id !== 'app__db');
    expect(errors(doc)).toEqual([]);
  });

  it('V7: a write edge into a lookup cache whose store has no write path fails (the B.5 refcache control)', () => {
    const doc = i1Doc();
    doc.edges = doc.edges
      .filter((e) => e.id !== 'app__db')
      .map((e) => (e.id === 'app__cache' ? { ...e, carries: 'both' as const } : e));
    expect(codes(doc)).toContain('E_NO_WRITE_PATH');
  });

  it.todo(
    'every Appendix B reference system (B.3–B.6, all 80 reference edges) validates with zero errors (needs E4-D3-04 reference systems)',
  );

  it('V7: a cache with no backing store, or a write policy without its route', () => {
    const doc = i1Doc();
    doc.edges = doc.edges.filter((e) => e.id !== 'cache__db' && e.id !== 'app__db');
    expect(codes(doc)).toContain('E_CACHE_NO_BACKING');
    const through = i1Doc();
    through.nodes.find((n) => n.id === 'cache')!.config.writePolicy = 'write-through';
    expect(codes(through)).toContain('E_CACHE_WRITE_ROUTE');
    const asyncInvalidate = i1Doc();
    asyncInvalidate.edges.find((e) => e.id === 'cache__db')!.mode = 'async';
    expect(codes(asyncInvalidate)).toContain('E_CACHE_WRITE_ROUTE');
  });

  it('R-CA: a cache without a backing edge, called next to exactly one store, routes its misses there', () => {
    const doc = i1Doc();
    doc.edges = doc.edges.filter((e) => e.id !== 'cache__db');
    const issues = validate(doc, bundles);
    expect(issues).toEqual([
      expect.objectContaining({ code: 'I_CACHE_ASIDE', severity: 'info', nodeId: 'cache' }),
    ]);
  });

  it('V8: workload and constraint ranges', () => {
    const doc = i1Doc();
    doc.workload = {
      ...doc.workload,
      rps: -1,
      readShare: 1.5,
      payloadKB: 0,
      peak: { multiplier: 0.5, durationSec: 900, perMonth: 1.5 },
    };
    doc.constraints = { ...doc.constraints, monthlyBudgetUsd: -1 };
    const fields = errors(doc)
      .filter((issue) => issue.code === 'E_WORKLOAD_RANGE')
      .map((issue) => issue.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        '/workload/rps',
        '/workload/readShare',
        '/workload/payloadKB',
        '/workload/peak/multiplier',
        '/workload/peak/perMonth',
        '/constraints/monthlyBudgetUsd',
      ]),
    );
  });

  it('V8: a file edge needs a whole number of records per file', () => {
    const doc = i1Doc();
    doc.edges[0] = { ...doc.edges[0]!, batchUnit: 'file' };
    expect(errors(doc)).toContainEqual(
      expect.objectContaining({ code: 'E_WORKLOAD_RANGE', field: '/workload/batch' }),
    );
  });

  it('V9: weights, shares, retries and calls; explicit weights that do not sum to 1 are normalised (info)', () => {
    const doc = i1Doc();
    doc.edges[1] = { ...doc.edges[1]!, weight: -1 };
    expect(codes(doc)).toContain('E_ROUTING');
    const retry = i1Doc();
    retry.edges[2] = {
      ...retry.edges[2]!,
      retry: { maxRetries: 11, failureRate: 2 },
      callsPerRequest: 0,
    };
    expect(errors(retry).filter((issue) => issue.code === 'E_CONFIG_RANGE')).toHaveLength(3);
    const weighted = i1Doc();
    weighted.edges[1] = { ...weighted.edges[1]!, weight: 3 };
    const issues = validate(weighted, bundles);
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'I_WEIGHTS_NORMALISED', severity: 'info' }),
    );
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('V10: autoscaling only on pools, with 1 ≤ min ≤ max and a target from 0.1 to 0.95', () => {
    const doc = i1Doc();
    doc.nodes.find((n) => n.id === 'db')!.policies = {
      autoscaling: { min: 1, max: 2, target: 0.6 },
    };
    expect(codes(doc)).toContain('E_CONFIG_RANGE');
    const pool = i1Doc();
    pool.nodes.find((n) => n.id === 'app')!.policies = {
      autoscaling: { min: 4, max: 2, target: 0.6 },
    };
    expect(codes(pool)).toContain('E_CONFIG_RANGE');
    pool.nodes.find((n) => n.id === 'app')!.policies = {
      autoscaling: { min: 2, max: 10, target: 0.6 },
    };
    expect(errors(pool)).toEqual([]);
  });

  it('V11: an item above the service maximum fails', () => {
    const doc = withGraph(
      [
        node('client', 'client.web'),
        node('app', 'compute.fargate'),
        node('t', 'nosql.dynamodb', { itemSizeKB: 400 }),
      ],
      [edge('client', 'app'), edge('app', 't')],
    );
    expect(errors(doc)).toEqual([]);
    doc.workload.payloadKB = 500;
    doc.nodes[2]!.config = {};
    expect(codes(doc)).toContain('E_LIMIT');
  });

  it('rejects a node variant queueWorker and an edge ID that is not a slug at the schema', () => {
    expect(
      ArchitectureDoc.safeParse({ ...i1Doc(), nodes: [node('w', 'queueWorker')] }).success,
    ).toBe(false);
    const doc = i1Doc();
    expect(
      ArchitectureDoc.safeParse({ ...doc, edges: [{ ...doc.edges[0]!, id: 'Client → GW' }] })
        .success,
    ).toBe(false);
  });
});
