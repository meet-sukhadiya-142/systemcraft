import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { defaultRawBundles, matchesGlob, resolveEdgeRule, type EdgeMode } from '../src/index.js';

const { catalog } = defaultRawBundles();
const roles = new Map(catalog.variants.map((variant) => [variant.id, variant.role]));
const endpoint = (id: string) => {
  const role = roles.get(id);
  if (!role) throw new Error(`Unknown variant ${id}`);
  return { id, role };
};
const verdict = (from: string, to: string, mode: EdgeMode): boolean =>
  resolveEdgeRule(catalog.edgeRules, endpoint(from), endpoint(to), mode).ok;

describe('matchesGlob', () => {
  it('matches exact IDs, prefixes, suffixes and inner wildcards', () => {
    expect(matchesGlob('objectStorage.s3', 'objectStorage.s3')).toBe(true);
    expect(matchesGlob('objectStorage.*', 'objectStorage.s3')).toBe(true);
    expect(matchesGlob('objectStorage.*', 'rdbms.postgres')).toBe(false);
    expect(matchesGlob('*.lambda', 'worker.lambda')).toBe(true);
    expect(matchesGlob('a*b*c', 'axxbyyc')).toBe(true);
    expect(matchesGlob('a*b*c', 'acb')).toBe(false);
    expect(matchesGlob('*', 'anything')).toBe(true);
  });
});

describe('resolveEdgeRule · COMPONENT-TAXONOMY §3 verification', () => {
  it('accepts every I1 edge in its stored mode', () => {
    const variantOf = new Map(i1.nodes.map((node) => [node.id, node.variant]));
    for (const edge of i1.edges) {
      const from = variantOf.get(edge.source) ?? '';
      const to = variantOf.get(edge.target) ?? '';
      expect(verdict(from, to, edge.mode as EdgeMode), `${from} → ${to}`).toBe(true);
    }
  });

  it.each([
    ['client.web', 'rdbms.postgres'],
    ['client.web', 'nosql.dynamodb'],
    ['external.api', 'compute.fargate'],
    ['cache.redis', 'compute.fargate'],
    ['queue.sqs', 'external.api'],
    ['rdbms.postgres', 'rdbms.mysql'],
    ['client.web', 'workflow.stepFunctions'],
  ])('rejects %s → %s in both modes', (from, to) => {
    expect(verdict(from, to, 'sync')).toBe(false);
    expect(verdict(from, to, 'async')).toBe(false);
  });

  it('rejects a sync enqueue but accepts the async one', () => {
    expect(verdict('compute.fargate', 'queue.sqs', 'sync')).toBe(false);
    expect(verdict('compute.fargate', 'queue.sqs', 'async')).toBe(true);
  });

  it.each(['compute.fargate', 'workflow.stepFunctions', 'queue.sqs', 'pubsub.sns', 'batch.glue'])(
    'accepts scheduler → %s only as async',
    (to) => {
      expect(verdict('scheduler.eventbridge', to, 'async')).toBe(true);
      expect(verdict('scheduler.eventbridge', to, 'sync')).toBe(false);
    },
  );

  it.each([
    'cdn.cloudfront',
    'apiGateway.http',
    'objectStorage.s3',
    'identity.cognito',
    'rdbms.postgres',
    'cache.redis',
    'external.api',
  ])('rejects scheduler → %s in both modes', (to) => {
    expect(verdict('scheduler.eventbridge', to, 'sync')).toBe(false);
    expect(verdict('scheduler.eventbridge', to, 'async')).toBe(false);
  });

  it('accepts an async cache → store edge with sync as the default mode', () => {
    const result = resolveEdgeRule(
      catalog.edgeRules,
      endpoint('cache.redis'),
      endpoint('rdbms.postgres'),
      'async',
    );
    expect(result.ok && result.defaultMode).toBe('sync');
  });

  it('decides by the first matching rule and reports its allowed modes', () => {
    const result = resolveEdgeRule(
      catalog.edgeRules,
      endpoint('scheduler.eventbridge'),
      endpoint('compute.fargate'),
      'sync',
    );
    expect(result).toMatchObject({ ok: false, code: 'E_EDGE_PAIR', allowedModes: ['async'] });
    const none = resolveEdgeRule(
      catalog.edgeRules,
      endpoint('client.web'),
      endpoint('rdbms.postgres'),
    );
    expect(none).toEqual({ ok: false, code: 'E_EDGE_PAIR', allowedModes: [] });
  });
});
