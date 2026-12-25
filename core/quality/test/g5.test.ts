// D-47 removed the external system from the palette; these legacy documents set its old defaults.
import {
  type ArchitectureDoc,
  type Counterfactual,
  type KnowledgeSubset,
  moveIdSchema,
  type PolicyContext,
  type ValidResult,
} from '@systemcraft/domain';
import { policyFor, PREDICATES } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import { rawFromDisk } from '../../knowledge/test/disk.js';
import { bundles, design, result } from '../../knowledge/test/helpers.js';
import { checklist, RULE_IDS, RULES } from '../src/index.js';

// KNW-05 / KNW-08 · G5: one firing and one quiet fixture per P0 checklist rule, escalations, P1 rules silent, and
// contract check 8 (every checklist predicateId and fix move exists). Rules on real samples (COST-08, REL-01, SEC-02
// on I1, B.3–B.6) run with real engine results in backend/src/modules/knowledge/policy.test.ts.

const raw = rawFromDisk();
const k = {
  digest: 'd'.repeat(64),
  traits: raw.traits,
  rules: raw.rules,
  capabilities: raw.capabilities,
  checklist: raw.checklist,
} as KnowledgeSubset;

const policy = (traits: string[] = []): PolicyContext =>
  policyFor(
    {
      rev: 1,
      confirmed: true,
      traits,
      spec: {
        domain: 'generic',
        summary: 't',
        capabilities: [],
        stated: [],
        unmapped: [],
        assumptions: [],
      },
    },
    [],
    k,
  );

interface Case {
  doc: ArchitectureDoc;
  result?: ValidResult;
  traits?: string[];
  counterfactuals?: Counterfactual[];
}

const items = (c: Case) =>
  checklist(c.doc, c.result ?? result(), policy(c.traits), k, bundles, c.counterfactuals ?? []);
const fired = (c: Case, ruleId: string) => items(c).filter((f) => f.item === ruleId);

const guarded = { retries: { max: 2, backoff: true }, circuitBreaker: true, idempotent: true };
const web = (
  rest: [string, string, Record<string, unknown>?, object?][],
  edges: string[],
  patch = {},
) => design([['client', 'client.web'], ...(rest as never[])], edges, patch);
const counterfactual = (ruleId: 'COST-04' | 'COST-06', alternative: number): Counterfactual => ({
  ruleId,
  nodeId: 'app',
  change: ruleId === 'COST-04' ? 'swap_to_lambda' : 'dynamo_capacity_mode',
  currentMicroUsd: 100_000_000,
  alternativeMicroUsd: alternative,
  alternativeRunId: 'run_aaaaaaaaaaaaaaaa',
});

/** [rule, a design where it fires, the nearest design where it does not]. */
const CASES: [string, Case, Case][] = [
  [
    'REL-01',
    { doc: design([['db', 'rdbms.postgres', { deployment: 'singleAz' }]], []) },
    { doc: design([['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }]], []) },
  ],
  [
    'REL-02',
    {
      doc: design(
        [
          ['q', 'queue.sqs', { dlq: false }],
          ['w', 'worker.fargate'],
        ],
        ['q->w async writes'],
      ),
    },
    {
      doc: design(
        [
          ['q', 'queue.sqs', { dlq: true }],
          ['w', 'worker.fargate'],
        ],
        ['q->w async writes'],
      ),
    },
  ],
  [
    'REL-03',
    {
      doc: design(
        [
          ['w', 'worker.fargate'],
          ['api', 'external.api', { timeoutMs: 1000 }],
        ],
        ['w->api sync writes'],
      ),
    },
    {
      doc: design(
        [
          ['w', 'worker.fargate', {}, guarded],
          ['api', 'external.api', { timeoutMs: 1000 }],
        ],
        ['w->api sync writes'],
      ),
    },
  ],
  [
    'REL-04',
    {
      doc: design(
        [
          ['q', 'queue.sqs'],
          ['w', 'worker.fargate'],
        ],
        ['q->w async writes'],
      ),
    },
    {
      doc: design(
        [
          ['q', 'queue.sqs'],
          ['w', 'worker.fargate', {}, { idempotent: true }],
        ],
        ['q->w async writes'],
      ),
    },
  ],
  [
    'REL-05',
    {
      doc: design([['app', 'compute.fargate']], [], {
        settings: { ...design([], []).settings, availabilityZones: 1 },
      }),
      traits: ['high_availability'],
    },
    { doc: design([['app', 'compute.fargate']], []), traits: ['high_availability'] },
  ],
  [
    'REL-06',
    {
      doc: design([['app', 'compute.fargate', { replicas: 1 }]], []),
      traits: ['high_availability'],
    },
    {
      doc: design([['app', 'compute.fargate', { replicas: 2 }]], []),
      traits: ['high_availability'],
    },
  ],
  [
    'SCL-01',
    {
      doc: design(
        [
          ['app', 'compute.fargate'],
          ['db', 'rdbms.postgres'],
        ],
        ['app->db sync both'],
      ),
    },
    {
      doc: design(
        [
          ['app', 'compute.fargate'],
          ['cache', 'cache.redis'],
          ['db', 'rdbms.postgres'],
        ],
        ['app->cache sync reads', 'cache->db sync reads', 'app->db sync writes'],
      ),
    },
  ],
  [
    'SCL-02',
    {
      doc: web(
        [
          ['app', 'compute.fargate'],
          ['db', 'rdbms.postgres'],
        ],
        ['client->app sync both', 'app->db sync writes'],
        {
          workload: {
            rps: 100,
            readShare: 0.5,
            payloadKB: 1,
            peak: { multiplier: 3, durationSec: 600, perMonth: 4 },
          },
        },
      ),
    },
    {
      doc: web(
        [
          ['app', 'compute.fargate'],
          ['db', 'rdbms.postgres'],
        ],
        ['client->app sync both', 'app->db sync writes'],
        { workload: { rps: 100, readShare: 0.5, payloadKB: 1 } },
      ),
    },
  ],
  [
    'SCL-03',
    {
      doc: design(
        [
          ['fn', 'serverless.lambda'],
          ['db', 'rdbms.postgres'],
        ],
        ['fn->db sync both'],
      ),
    },
    {
      doc: design(
        [
          ['fn', 'serverless.lambda'],
          ['svc', 'compute.fargate'],
          ['db', 'rdbms.postgres'],
        ],
        ['fn->svc sync both', 'svc->db sync both'],
      ),
    },
  ],
  [
    'SCL-04',
    {
      doc: design([['t', 'nosql.dynamodb']], []),
      result: result({
        baseline: {},
        peak: { nodes: { t: { utilisation: { hotPartitionWrites: 3.6 } } } },
      }),
    },
    {
      doc: design([['t', 'nosql.dynamodb']], []),
      result: result({
        baseline: {},
        peak: { nodes: { t: { utilisation: { hotPartitionWrites: 0.36 } } } },
      }),
    },
  ],
  [
    'SCL-05',
    {
      doc: design(
        [['app', 'compute.fargate', {}, { autoscaling: { min: 2, max: 4, target: 0.7 } }]],
        [],
      ),
      result: result({ baseline: { nodes: { app: { effectiveReplicas: 4 } } } }),
    },
    {
      doc: design(
        [['app', 'compute.fargate', {}, { autoscaling: { min: 2, max: 4, target: 0.7 } }]],
        [],
      ),
      result: result({ baseline: { nodes: { app: { effectiveReplicas: 3 } } } }),
    },
  ],
  [
    'SCL-06',
    {
      doc: design(
        [
          ['gw', 'apiGateway.http'],
          ['app', 'compute.fargate', { replicas: 3 }],
        ],
        ['gw->app sync both'],
      ),
    },
    {
      doc: design(
        [
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate', { replicas: 3 }],
        ],
        ['lb->app sync both'],
      ),
    },
  ],
  [
    'SCL-07',
    {
      doc: design([['fn', 'serverless.lambda']], []),
      result: result({ baseline: { nodes: { fn: { utilisation: { concurrency: 1.2 } } } } }),
    },
    {
      doc: design([['fn', 'serverless.lambda']], []),
      result: result({ baseline: { nodes: { fn: { utilisation: { concurrency: 0.5 } } } } }),
    },
  ],
  [
    'SCL-08',
    {
      doc: design([['db', 'rdbms.postgres']], []),
      result: result({ baseline: { nodes: { db: { utilisation: { connections: 1.3 } } } } }),
    },
    {
      doc: design([['db', 'rdbms.postgres']], []),
      result: result({ baseline: { nodes: { db: { utilisation: { connections: 0.5 } } } } }),
    },
  ],
  [
    'PERF-01',
    {
      doc: design([], []),
      result: result({
        baseline: { paths: [{ pathId: 'read', nodeIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }] },
      }),
    },
    {
      doc: design([], []),
      result: result({ baseline: { paths: [{ pathId: 'read', nodeIds: ['a', 'b', 'c'] }] } }),
    },
  ],
  [
    'PERF-02',
    {
      doc: design([], []),
      result: result({ baseline: { nodes: { db: { health: 'warning', rho: 0.8 } } } }),
    },
    {
      doc: design([], []),
      result: result({ baseline: { nodes: { db: { health: 'healthy', rho: 0.5 } } } }),
    },
  ],
  [
    'COST-01',
    {
      doc: design([], []),
      result: result(undefined, { cost: { status: 'AVAILABLE', totalMicroUsd: 1_400_000_000 } }),
    },
    {
      doc: design([], []),
      result: result(undefined, { cost: { status: 'AVAILABLE', totalMicroUsd: 1_000_000_000 } }),
    },
  ],
  [
    'COST-02',
    {
      doc: design([['db', 'rdbms.postgres']], []),
      result: result({ baseline: { nodes: { db: { rho: 0.1 } } } }),
    },
    {
      doc: design([['db', 'rdbms.postgres']], []),
      result: result({ baseline: { nodes: { db: { rho: 0.5 } } } }),
    },
  ],
  [
    'COST-03',
    { doc: design([['app', 'compute.fargate']], []) },
    { doc: design([['app', 'compute.fargate', { arch: 'arm64' }]], []) },
  ],
  [
    'COST-04',
    { doc: design([], []), counterfactuals: [counterfactual('COST-04', 60_000_000)] },
    { doc: design([], []), counterfactuals: [counterfactual('COST-04', 160_000_000)] },
  ],
  [
    'COST-05',
    { doc: design([['gw', 'apiGateway.rest']], []) },
    { doc: design([['gw', 'apiGateway.rest', { usagePlans: true }]], []) },
  ],
  [
    'COST-06',
    { doc: design([], []), counterfactuals: [counterfactual('COST-06', 60_000_000)] },
    {
      doc: design([], []),
      counterfactuals: [counterfactual('COST-06', null as unknown as number)],
    },
  ],
  [
    'COST-08',
    {
      doc: web(
        [
          ['gw', 'apiGateway.http'],
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate'],
        ],
        ['client->gw sync both', 'gw->lb sync both', 'lb->app sync both'],
      ),
    },
    {
      doc: web(
        [
          ['gw', 'apiGateway.rest', { usagePlans: true }],
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate'],
        ],
        ['client->gw sync both', 'gw->lb sync both', 'lb->app sync both'],
      ),
    },
  ],
  [
    'SEC-01',
    {
      doc: web(
        [
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate'],
        ],
        ['client->lb sync both', 'lb->app sync both'],
      ),
    },
    {
      doc: web(
        [
          ['waf', 'waf.webAcl'],
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate'],
        ],
        ['client->waf sync both', 'waf->lb sync both', 'lb->app sync both'],
      ),
    },
  ],
  [
    'SEC-02',
    { doc: web([['db', 'rdbms.postgres']], ['client->db sync both']) },
    { doc: web([['files', 'objectStorage.s3']], ['client->files sync writes']) },
  ],
  [
    'DATA-01',
    {
      doc: design(
        [
          ['app', 'compute.fargate'],
          ['t', 'nosql.dynamodb', { readConsistency: 'eventual' }],
        ],
        ['app->t sync both'],
      ),
      traits: ['payments'],
    },
    {
      doc: design(
        [
          ['app', 'compute.fargate'],
          ['t', 'nosql.dynamodb', { readConsistency: 'strong' }],
        ],
        ['app->t sync both'],
      ),
      traits: ['payments'],
    },
  ],
  [
    'DATA-02',
    {
      doc: web(
        [
          ['app', 'compute.fargate'],
          ['cache', 'cache.redis'],
        ],
        ['client->app sync both', 'app->cache sync writes'],
      ),
    },
    {
      doc: web(
        [
          ['app', 'compute.fargate'],
          ['db', 'rdbms.postgres'],
        ],
        ['client->app sync both', 'app->db sync writes'],
      ),
    },
  ],
  [
    'TEN-01',
    {
      doc: web(
        [
          ['lb', 'loadBalancer.alb'],
          ['app', 'compute.fargate'],
        ],
        ['client->lb sync both', 'lb->app sync both'],
      ),
      traits: ['multi_tenant'],
    },
    {
      doc: web(
        [
          ['gw', 'apiGateway.rest', { usagePlans: true }],
          ['app', 'compute.fargate'],
        ],
        ['client->gw sync both', 'gw->app sync both'],
      ),
      traits: ['multi_tenant'],
    },
  ],
  [
    'TEN-02',
    { doc: design([['db', 'rdbms.aurora', { isolation: 'pool' }]], []) },
    { doc: design([['db', 'rdbms.aurora', { isolation: 'pool', tenantKey: 'tenantId' }]], []) },
  ],
];

describe('G5 checklist: one firing and one quiet fixture per P0 rule (KNW-05)', () => {
  it('covers every P0 rule of the catalogue', () => {
    const p0 = k.checklist
      .filter((r) => r.priority === 'P0')
      .map((r) => r.ruleId)
      .sort();
    expect(CASES.map(([id]) => id).sort()).toEqual(p0);
    expect(p0).toHaveLength(29);
  });

  it.each(CASES)(
    '%s fires on its fixture and stays quiet on the nearest fix',
    (ruleId, firing, quiet) => {
      const found = fired(firing, ruleId);
      expect(found.length, `${ruleId} should fire`).toBeGreaterThan(0);
      for (const finding of found) {
        const rule = k.checklist.find((r) => r.ruleId === ruleId)!;
        expect(finding.source).toBe('checklist');
        expect(finding.message).toContain(rule.fix.text);
        if (rule.fix.moveId) expect(finding.fixMoveId).toBe(rule.fix.moveId);
      }
      expect(fired(quiet, ruleId), `${ruleId} should be quiet`).toEqual([]);
    },
  );

  it('thresholds are shown with the finding (D-23)', () => {
    const [scl01] = fired(CASES.find(([id]) => id === 'SCL-01')![1], 'SCL-01');
    expect(scl01?.message).toMatch(/threshold: 70 %/);
  });

  it('REL-01 is an error with high_availability and a warning without it', () => {
    const single = { doc: design([['db', 'rdbms.postgres', { deployment: 'singleAz' }]], []) };
    expect(fired(single, 'REL-01')[0]?.severity).toBe('warn');
    expect(fired({ ...single, traits: ['high_availability'] }, 'REL-01')[0]?.severity).toBe(
      'error',
    );
  });

  it('TEN-01 escalates to an error with multi_tenant', () => {
    expect(fired(CASES.find(([id]) => id === 'TEN-01')![1], 'TEN-01')[0]?.severity).toBe('error');
  });

  it('P1 rules (COST-07, OPS-01) return nothing in the core release', () => {
    const p1 = k.checklist.filter((r) => r.priority === 'P1').map((r) => r.ruleId);
    expect(p1.sort()).toEqual(['COST-07', 'OPS-01']);
    for (const [, firing] of CASES) for (const f of items(firing)) expect(p1).not.toContain(f.item);
  });

  it('findings are sorted errors first and never change the engine result (no resultHash change)', () => {
    const doc = web(
      [
        ['db', 'rdbms.postgres', { deployment: 'singleAz' }],
        ['gw', 'apiGateway.rest'],
      ],
      ['client->db sync both'],
    );
    const r = result();
    const before = JSON.stringify(r);
    const found = checklist(doc, r, policy(), k, bundles);
    expect(JSON.stringify(r)).toBe(before);
    const ranks = found.map((f) => ({ error: 0, warn: 1, info: 2 })[f.severity]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });
});

describe('contract check 8: the checklist registry', () => {
  it('every checklist predicateId exists in the G5 registry and every fix move is in the MoveId union', () => {
    for (const rule of k.checklist) {
      expect(RULE_IDS, rule.ruleId).toContain(rule.predicateId);
      if (rule.fix.moveId)
        expect(moveIdSchema.safeParse(rule.fix.moveId).success, rule.ruleId).toBe(true);
    }
    expect(Object.keys(RULES)).toHaveLength(k.checklist.length);
  });

  it('every rule and capability predicateId exists in the knowledge registry', () => {
    for (const r of k.rules) expect(Object.keys(PREDICATES), r.ruleId).toContain(r.predicateId);
    for (const c of k.capabilities) expect(Object.keys(PREDICATES), c.id).toContain(c.predicateId);
  });
});
