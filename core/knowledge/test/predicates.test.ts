// D-47 removed the external system from the palette; these legacy documents set its old defaults.
import type { KnowledgeSubset, PolicyContext } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { evaluatePredicate } from '../src/evaluate-predicate.js';
import { policyFor } from '../src/policy.js';
import { rawFromDisk } from './disk.js';
import { bundles, design, result } from './helpers.js';

// KNW-07 · predicates check paths and policies, never names (A§10.4.4). Small designs over the real catalog; the
// seed-level controls on real engine results run in backend/src/modules/knowledge/policy.test.ts.

const raw = rawFromDisk();
const k = {
  digest: 'd'.repeat(64),
  traits: raw.traits,
  rules: raw.rules,
  capabilities: raw.capabilities,
  checklist: raw.checklist,
} as KnowledgeSubset;

const policy = (traits: string[] = [], musts: string[] = []): PolicyContext =>
  policyFor(
    {
      rev: 1,
      confirmed: true,
      traits,
      spec: {
        domain: 'generic',
        summary: 'test',
        capabilities: musts.map((id) => ({ id, level: 'must' as const })),
        stated: [],
        unmapped: [],
        assumptions: [],
      },
    },
    [],
    k,
  );

const run = (id: string, doc: ReturnType<typeof design>, p = policy(), r = result()) =>
  evaluatePredicate(id, doc, r, p, bundles);

const guarded = { retries: { max: 2, backoff: true }, circuitBreaker: true, idempotent: true };

/** A checkout that pays synchronously: client → lb → api → pay, order state in PostgreSQL. */
const syncCheckout = (apiPolicies: Record<string, unknown> = guarded) =>
  design(
    [
      ['client', 'client.web'],
      ['lb', 'loadBalancer.alb'],
      ['api', 'compute.fargate', {}, apiPolicies],
      ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
      ['pay', 'external.payment', { timeoutMs: 3000 }],
    ],
    ['client->lb sync both', 'lb->api sync both', 'api->db sync writes', 'api->pay sync writes'],
  );

/** The same checkout with the payment moved behind a queue and an idempotent worker. */
const queuedCheckout = design(
  [
    ['client', 'client.web'],
    ['lb', 'loadBalancer.alb'],
    ['api', 'compute.fargate'],
    ['orders', 'queue.sqs'],
    ['worker', 'worker.fargate', {}, guarded],
    ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
    ['pay', 'external.payment', { timeoutMs: 3000 }],
  ],
  [
    'client->lb sync both',
    'lb->api sync both',
    'api->orders async writes',
    'orders->worker async writes',
    'worker->db sync writes',
    'worker->pay sync writes',
  ],
);

describe('payments.checkout and TR-18 (KNW-07)', () => {
  it('a synchronous, guarded payment path covers payments.checkout under requires_sync_confirmation', () => {
    const outcome = run('payment_checkout', syncCheckout(), policy(['requires_sync_confirmation']));
    expect(outcome.status).toBe('pass');
    expect(outcome.evidence.edgeIds).toContain('api__pay');
    expect(outcome.evidence.nodeIds).toEqual(expect.arrayContaining(['api', 'db', 'pay']));
  });

  it('without requires_sync_confirmation the same design is a gap on api__pay (no buffered idempotent worker)', () => {
    const outcome = run('payment_checkout', syncCheckout());
    expect(outcome.status).toBe('fail');
    expect(outcome.reason).toMatch(
      /api__pay is not made by an idempotent worker behind a durable buffer/,
    );
  });

  it('a payment queued behind a buffer covers payments.checkout without the trait', () => {
    expect(run('payment_checkout', queuedCheckout).status).toBe('pass');
  });

  it('a queue on the payment path under requires_sync_confirmation violates TR-18 and is a payments gap', () => {
    const p = policy(['requires_sync_confirmation']);
    expect(run('sync_confirmation_path', queuedCheckout, p).status).toBe('fail');
    expect(run('payment_checkout', queuedCheckout, p).reason).toMatch(/queue or asynchronous hop/);
    expect(run('sync_confirmation_path', syncCheckout(), p).status).toBe('pass');
  });

  it('a payment only a schedule starts is a gap: no customer can pay', () => {
    const scheduled = design(
      [
        ['client', 'client.web'],
        ['api', 'compute.fargate'],
        ['cron', 'scheduler.eventbridge'],
        ['jobs', 'worker.lambda'],
        ['orders', 'queue.sqs'],
        ['worker', 'worker.fargate', {}, guarded],
        ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
        ['pay', 'external.payment'],
      ],
      [
        'client->api sync both',
        'api->db sync both',
        'cron->jobs async writes',
        'jobs->orders async writes',
        'orders->worker async writes',
        'worker->db sync writes',
        'worker->pay sync writes',
      ],
    );
    const outcome = run('payment_checkout', scheduled);
    expect(outcome.status).toBe('fail');
    expect(outcome.reason).toBe('no customer request leads to pay, only cron');
  });

  it('missing retries or circuit breaker on the caller is a gap', () => {
    const outcome = run(
      'payment_checkout',
      syncCheckout({ idempotent: true }),
      policy(['requires_sync_confirmation']),
    );
    expect(outcome.reason).toMatch(/lacks retries with backoff, a circuit breaker/);
  });

  it('renaming a node to "payment" without the path is still a gap: predicates never read names', () => {
    const renamed = design(
      [
        ['client', 'client.web'],
        ['payment', 'compute.fargate', {}, guarded],
        ['db', 'rdbms.postgres', { deployment: 'multiAzInstance' }],
      ],
      ['client->payment sync both', 'payment->db sync writes'],
    );
    expect(run('payment_checkout', renamed).status).toBe('fail');
    expect(run('payment_checkout', renamed).reason).toBe('no payment provider in the design');
  });
});

describe('notifications.email (KNW-07)', () => {
  const mail = (dlq: boolean) =>
    design(
      [
        ['api', 'compute.fargate'],
        ['mailq', 'queue.sqs', { dlq }],
        ['mailer', 'worker.lambda'],
        ['ses', 'email.ses'],
      ],
      ['api->mailq async writes', 'mailq->mailer async writes', 'mailer->ses sync writes'],
    );

  it('async into a queue with a DLQ, then a consumer, then the email sink, is covered', () => {
    expect(run('async_notifications', mail(true)).status).toBe('pass');
  });

  it('removing the DLQ is a gap naming the queue', () => {
    const outcome = run('async_notifications', mail(false));
    expect(outcome.status).toBe('fail');
    expect(outcome.evidence.nodeIds).toContain('mailq');
    expect(outcome.reason).toBe('mailq has no dead-letter queue');
  });
});

describe('durability.no_data_loss (KNW-07)', () => {
  const pipeline = (retentionSec: number, consumer = { idempotent: true }) =>
    design(
      [
        ['devices', 'client.web'],
        ['stream', 'stream.kinesis', { retentionSec }],
        ['enrich', 'worker.lambda', {}, consumer],
        ['lake', 'objectStorage.s3'],
      ],
      ['devices->stream sync writes', 'stream->enrich async writes', 'enrich->lake async writes'],
    );
  const drained = result({
    baseline: { queues: { stream: { drainSec: 90_000 } } },
    peak: { queues: { stream: { drainSec: 172_800 } } },
  });

  it('retention exactly equal to the worst drain time is a gap; one second more passes', () => {
    const equal = run('no_data_loss', pipeline(172_800), policy(), drained);
    expect(equal.status).toBe('fail');
    expect(equal.reason).toMatch(/stream retention is not above its worst drain time of 172800 s/);
    expect(run('no_data_loss', pipeline(172_801), policy(), drained).status).toBe('pass');
  });

  it('a buffer that never drains can never be covered', () => {
    const never = result({ baseline: { queues: { stream: { drainSec: 'unbounded' } } } });
    expect(run('no_data_loss', pipeline(31_536_000), policy(), never).reason).toMatch(
      /never drains/,
    );
  });

  it('a non-idempotent consumer is a gap', () => {
    const outcome = run(
      'no_data_loss',
      pipeline(172_801, { idempotent: false }),
      policy(),
      drained,
    );
    expect(outcome.reason).toMatch(/enrich consumes stream but is not idempotent/);
  });

  it('a single-AZ system of record is a gap', () => {
    const doc = pipeline(172_801);
    doc.nodes.push({
      id: 'db',
      type: 'rdbms',
      variant: 'rdbms.postgres',
      label: 'db',
      config: { deployment: 'singleAz' },
    });
    doc.edges.push({
      id: 'enrich__db',
      source: 'enrich',
      target: 'db',
      mode: 'sync',
      carries: 'writes',
    });
    expect(run('no_data_loss', doc, policy(), drained).reason).toMatch(
      /db is a system of record in a single availability zone/,
    );
  });
});

describe('edge admission, availability and tenancy predicates', () => {
  it('edge.admission_control needs a limiter, WAF or gateway before the first service on every public path', () => {
    const bare = design(
      [
        ['client', 'client.web'],
        ['lb', 'loadBalancer.alb'],
        ['app', 'compute.fargate'],
      ],
      ['client->lb sync both', 'lb->app sync both'],
    );
    expect(run('edge_admission_control', bare).status).toBe('fail');
    const guardedEdge = design(
      [
        ['client', 'client.web'],
        ['waf', 'waf.webAcl'],
        ['lb', 'loadBalancer.alb'],
        ['app', 'compute.fargate'],
      ],
      ['client->waf sync both', 'waf->lb sync both', 'lb->app sync both'],
    );
    expect(run('edge_admission_control', guardedEdge).status).toBe('pass');
  });

  it('availability.high needs multi-AZ stateful tiers and two replicas per stateless tier', () => {
    const tiers = (deployment: string, replicas: number) =>
      design(
        [
          ['app', 'compute.fargate', { replicas }],
          ['db', 'rdbms.postgres', { deployment }],
        ],
        ['app->db sync both'],
      );
    expect(run('high_availability', tiers('multiAzInstance', 2)).status).toBe('pass');
    expect(run('high_availability', tiers('singleAz', 2)).reason).toMatch(
      /db is a single-AZ stateful tier/,
    );
    expect(run('high_availability', tiers('multiAzCluster', 1)).reason).toMatch(
      /app runs fewer than two replicas/,
    );
  });

  it('tenancy.isolation needs a declared model and a tenant key on pooled data', () => {
    const store = (config: Record<string, unknown>) =>
      design(
        [
          ['app', 'compute.fargate'],
          ['db', 'rdbms.aurora', config],
        ],
        ['app->db sync both'],
      );
    expect(run('tenant_isolation', store({})).status).toBe('fail');
    expect(run('tenant_isolation', store({ isolation: 'bridge' })).reason).toMatch(
      /without a tenant key/,
    );
    expect(
      run('tenant_isolation', store({ isolation: 'bridge', tenantKey: 'tenantId' })).status,
    ).toBe('pass');
  });
});

describe('apigw_to_alb eligibility (ARCHITECTURE §5.13, written for module 12)', () => {
  const ingress = (gateway: string, config: Record<string, unknown> = {}) =>
    design(
      [
        ['client', 'client.web'],
        ['gw', gateway, config],
        ['lb', 'loadBalancer.alb'],
        ['app', 'compute.fargate'],
      ],
      ['client->gw sync both', 'gw->lb sync both', 'lb->app sync both'],
    );

  it('a plain HTTP API in front of an ALB is eligible', () => {
    const outcome = run('apigw_to_alb', ingress('apiGateway.http'));
    expect(outcome.status).toBe('pass');
    expect(outcome.reason).toBe('eligible: gw');
  });

  it('usage plans, API keys or a confirmed usage-plans MUST block it', () => {
    expect(run('apigw_to_alb', ingress('apiGateway.rest', { usagePlans: true })).reason).toMatch(
      /usage plans/,
    );
    expect(run('apigw_to_alb', ingress('apiGateway.http', { apiKeys: true })).reason).toMatch(
      /API keys/,
    );
    expect(
      run(
        'apigw_to_alb',
        ingress('apiGateway.http'),
        policy(['multi_tenant'], ['tenancy.rate_limiting']),
      ).reason,
    ).toMatch(/confirmed MUST needs per-client throttling/);
  });

  it('a design without an HTTP or REST gateway is not applicable', () => {
    const noGateway = design(
      [
        ['client', 'client.web'],
        ['app', 'compute.fargate'],
      ],
      ['client->app sync both'],
    );
    expect(run('apigw_to_alb', noGateway).status).toBe('not_applicable');
  });
});

it('an unknown predicate fails rather than passing silently', () => {
  expect(run('no_such_predicate', design([], [])).status).toBe('fail');
});
