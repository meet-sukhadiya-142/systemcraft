import { describe, expect, it } from 'vitest';
import type { EdgeRule, VariantDef } from '@systemcraft/domain';
import { catalogData } from '../src/data.js';
import { loadBundles, resolveEdgeRule } from '../src/index.js';
import cases from '../fixtures/edge-rule-cases.json' with { type: 'json' };

// E1-D1-02: the single first-match resolver (CONTRACTS §3.2) and the shared (source, target, mode) → verdict table that
// the canvas, V3 and the DSL parser also run.

const loaded = loadBundles({ ...catalogData, cards: [] });
if (!loaded.ok) {
  throw new Error(JSON.stringify(loaded.issues));
}
const { catalog } = loaded.bundles;
const variant = (id: string): VariantDef => {
  const found = catalog.variants.find((candidate) => candidate.id === id);
  if (found === undefined) {
    throw new Error(`no variant ${id}`);
  }
  return found;
};
/** A P0-lite scheduler arrives with E4's D3 data; its role is all the resolver reads. */
const scheduler: VariantDef = {
  ...variant('client.web'),
  id: 'scheduler.eventbridge',
  family: 'scheduler',
  role: 'entry',
};

describe('resolveEdgeRule', () => {
  it.each(cases)('$case', ({ source, target, mode, ok }) => {
    const verdict = resolveEdgeRule(
      catalog.edgeRules,
      variant(source),
      variant(target),
      mode as 'sync' | 'async',
    );
    expect(verdict.ok).toBe(ok);
  });

  it('defaults to the first listed mode when connecting: sync into compute, async into buffers', () => {
    const toCompute = resolveEdgeRule(
      catalog.edgeRules,
      variant('loadBalancer.alb'),
      variant('compute.fargate'),
    );
    const toQueue = resolveEdgeRule(
      catalog.edgeRules,
      variant('compute.fargate'),
      variant('queue.sqs'),
    );
    expect(toCompute).toMatchObject({ ok: true, defaultMode: 'sync' });
    expect(toQueue).toMatchObject({ ok: true, defaultMode: 'async' });
  });

  it('names the allowed modes when the first matching rule does not list the edge mode', () => {
    expect(
      resolveEdgeRule(catalog.edgeRules, variant('queue.sqs'), variant('worker.fargate'), 'sync'),
    ).toEqual({
      ok: false,
      code: 'E_EDGE_PAIR',
      allowedModes: ['async'],
    });
  });

  it('returns the first matching rule even when a later rule would accept the mode', () => {
    const rules: EdgeRule[] = [
      { from: 'compute', to: 'store', modes: ['async'] },
      { from: 'compute', to: 'store', modes: ['sync'] },
    ];
    expect(
      resolveEdgeRule(rules, variant('compute.fargate'), variant('rdbms.postgres'), 'sync'),
    ).toMatchObject({
      ok: false,
      allowedModes: ['async'],
    });
  });

  it('accepts a scheduler only as async, to every destination it may reach', () => {
    for (const target of ['compute.fargate', 'queue.sqs']) {
      expect(resolveEdgeRule(catalog.edgeRules, scheduler, variant(target), 'async').ok).toBe(true);
      expect(resolveEdgeRule(catalog.edgeRules, scheduler, variant(target), 'sync').ok).toBe(false);
    }
    for (const target of [
      'cdn.cloudfront',
      'apiGateway.http',
      'objectStorage.s3',
      'rdbms.postgres',
      'cache.redis',
      'external.api',
    ]) {
      for (const mode of ['sync', 'async'] as const) {
        expect(resolveEdgeRule(catalog.edgeRules, scheduler, variant(target), mode).ok).toBe(false);
      }
    }
  });

  it('accepts every B.1 (I1) reference edge', () => {
    const edges: [string, string][] = [
      ['client.web', 'apiGateway.http'],
      ['apiGateway.http', 'loadBalancer.alb'],
      ['loadBalancer.alb', 'compute.fargate'],
      ['compute.fargate', 'cache.redis'],
      ['cache.redis', 'rdbms.postgres'],
      ['compute.fargate', 'rdbms.postgres'],
    ];
    for (const [source, target] of edges) {
      expect(resolveEdgeRule(catalog.edgeRules, variant(source), variant(target), 'sync').ok).toBe(
        true,
      );
    }
  });
});
