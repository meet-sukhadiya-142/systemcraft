import b3 from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5 from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6 from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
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
    expect(matchesGlob('*.lambda', 'serverless.lambda')).toBe(true);
    expect(matchesGlob('a*b*c', 'axxbyyc')).toBe(true);
    expect(matchesGlob('a*b*c', 'acb')).toBe(false);
    expect(matchesGlob('*', 'anything')).toBe(true);
  });
});

describe('resolveEdgeRule · COMPONENT-TAXONOMY §3 verification', () => {
  it.each([
    ['I1', i1],
    ['B.3', b3],
    ['B.4', b4],
    ['B.5', b5],
    ['B.6', b6],
  ] as const)('accepts every %s edge in its stored mode', (_name, doc) => {
    const variantOf = new Map(doc.nodes.map((node) => [node.id, node.variant]));
    for (const edge of doc.edges) {
      const from = variantOf.get(edge.source) ?? '';
      const to = variantOf.get(edge.target) ?? '';
      expect(verdict(from, to, edge.mode as EdgeMode), `${from} → ${to}`).toBe(true);
    }
  });

  it.each([
    ['client.web', 'rdbms.postgres'],
    ['client.web', 'nosql.dynamodb'],
    ['cache.redis', 'compute.fargate'],
    ['rdbms.postgres', 'rdbms.mysql'],
    ['pubsub.sns', 'cdn.cloudfront'],
    ['realtime.websocket', 'client.web'],
    ['objectStorage.s3', 'loadBalancer.alb'],
  ])('rejects %s → %s in both modes', (from, to) => {
    expect(verdict(from, to, 'sync')).toBe(false);
    expect(verdict(from, to, 'async')).toBe(false);
  });

  it('lets only DNS lead from the entrance back to the edge', () => {
    expect(verdict('dns.route53', 'cdn.cloudfront', 'sync')).toBe(true);
    expect(verdict('dns.route53', 'cdn.cloudfront', 'async')).toBe(false);
    expect(verdict('loadBalancer.alb', 'cdn.cloudfront', 'sync')).toBe(false);
    expect(verdict('apiGateway.http', 'cdn.cloudfront', 'sync')).toBe(false);
  });

  it('rejects a sync enqueue but accepts the async one', () => {
    expect(verdict('compute.fargate', 'queue.sqs', 'sync')).toBe(false);
    expect(verdict('compute.fargate', 'queue.sqs', 'async')).toBe(true);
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
      endpoint('compute.fargate'),
      endpoint('queue.sqs'),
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
