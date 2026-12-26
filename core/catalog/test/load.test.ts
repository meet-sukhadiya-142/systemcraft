import { describe, expect, it } from 'vitest';
import {
  catalogResponse,
  defaultRawBundles,
  loadBundles,
  parseConfigSchema,
  validateConfig,
  type RawBundles,
} from '../src/index.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error(loaded.issues.join('\n'));

/** The committed catalog with one variant moved out of the delivery scope (P2). */
function withP2Variant(id: string) {
  const raw = defaultRawBundles();
  const result = loadBundles({
    ...raw,
    catalog: {
      ...raw.catalog,
      variants: raw.catalog.variants.map((v) => (v.id === id ? { ...v, priority: 'P2' } : v)),
    },
  });
  if (!result.ok) throw new Error(result.issues.join('\n'));
  return result;
}

describe('loadBundles', () => {
  it('loads the committed catalog with stable digests', () => {
    const again = loadBundles(defaultRawBundles());
    expect(again.ok && again.bundles.catalog.digest).toBe(loaded.bundles.catalog.digest);
    expect(loaded.bundles.catalog.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded.bundles.pricing.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded.bundles.catalog.edgeRules).toHaveLength(31);
  });

  it('makes every variant of the I1 design selectable', () => {
    for (const id of [
      'client.web',
      'apiGateway.http',
      'loadBalancer.alb',
      'compute.fargate',
      'cache.redis',
      'rdbms.postgres',
    ]) {
      expect(loaded.selectable[id], id).toEqual({ selectable: true });
    }
  });

  it('keeps unsupported variants unselectable with a reason', () => {
    expect(withP2Variant('cdn.cloudfront').selectable['cdn.cloudfront']).toEqual({
      selectable: false,
      reason: 'Outside the delivery scope (P2)',
    });
    const raw = defaultRawBundles();
    const withoutSqs = loadBundles({
      ...raw,
      catalog: {
        ...raw.catalog,
        capacity: raw.catalog.capacity.filter((entry) => entry.variant !== 'queue.sqs'),
      },
    });
    if (!withoutSqs.ok) throw new Error(withoutSqs.issues.join('\n'));
    expect(withoutSqs.selectable['queue.sqs']).toEqual({
      selectable: false,
      reason: 'Capacity is not modelled yet',
    });
  });

  it('makes every P0 and P0-lite variant selectable', () => {
    const locked = Object.entries(loaded.selectable)
      .filter(([, s]) => !s.selectable)
      .map(([id, s]) => `${id}: ${s.reason ?? '?'}`);
    expect(locked).toEqual([]);
  });

  it('labels every figure AWS does not publish as an assumption, never an official quota', () => {
    const { capacity, latency } = loaded.bundles.catalog;
    const labelled = (variant: string) =>
      [...capacity, ...latency].filter((e) => e.variant === variant);
    for (const variant of [
      'cache.memcached',
      'cache.dax',
      'dns.globalAccelerator',
      'streamProcessor.flink',
      'streamProcessor.emrFlink',
    ]) {
      const entries = labelled(variant).filter((e) =>
        ['benchmark_assumption', 'derived_formula'].includes(e.sourceType),
      );
      expect(entries.length, variant).toBeGreaterThan(0);
      for (const e of entries) expect(e.rationale?.length ?? 0, variant).toBeGreaterThan(20);
    }
  });

  it('D-47 has the 33 reference components, named and grouped as in the reference, and the two parts of a batch pipeline', () => {
    const { families, variants, variantAliases } = loaded.bundles.catalog;
    const order = new Map(families.map((f) => [f.id, f]));
    const palette = [...variants]
      .sort((a, b) => (order.get(a.family)?.order ?? 0) - (order.get(b.family)?.order ?? 0))
      .map((v) => [order.get(v.family)?.group, v.label]);
    expect(palette).toEqual([
      ['Source', 'Client'],
      // This one and the warehouse are added for the data pipeline of the problem statement (errata 2026-12-25).
      ['Source', 'File drops (batch)'],
      ['Traffic', 'CloudFront'],
      ['Traffic', 'ALB'],
      ['Traffic', 'NLB'],
      ['Traffic', 'API Gateway (REST)'],
      ['Traffic', 'API Gateway (HTTP)'],
      ['Traffic', 'WAF'],
      ['Traffic', 'Route 53'],
      ['Traffic', 'Global Accelerator'],
      ['Compute', 'ECS (Fargate)'],
      ['Compute', 'ECS (EC2)'],
      ['Compute', 'EKS'],
      ['Compute', 'Lambda'],
      ['Compute', 'Lambda (Worker)'],
      ['Compute', 'ECS Worker'],
      ['Compute', 'API Gateway (WebSocket)'],
      ['Compute', 'Kinesis Data Analytics'],
      ['Compute', 'EMR (Flink)'],
      ['Storage', 'ElastiCache (Redis)'],
      ['Storage', 'ElastiCache (Memcached)'],
      ['Storage', 'DynamoDB DAX'],
      ['Storage', 'RDS (PostgreSQL)'],
      ['Storage', 'RDS (MySQL)'],
      ['Storage', 'Aurora (PostgreSQL)'],
      ['Storage', 'Aurora (MySQL)'],
      ['Storage', 'OpenSearch'],
      ['Storage', 'DynamoDB'],
      ['Storage', 'MSK (Kafka)'],
      ['Storage', 'Kinesis Data Streams'],
      ['Storage', 'SQS'],
      ['Storage', 'SNS'],
      ['Storage', 'EventBridge'],
      ['Storage', 'S3'],
      ['Storage', 'Redshift Serverless'],
    ]);
    const ids = new Set(variants.map((v) => v.id));
    for (const alias of variantAliases) {
      expect(ids.has(alias.from)).toBe(false);
      expect(ids.has(alias.to)).toBe(true);
    }
    expect(variantAliases.map((a) => a.from).sort()).toEqual([
      'apiGateway.websocket',
      'client.mobile',
      'client.partner',
      'eventBus.eventbridge',
      'loadBalancer.dns',
      'queue.sqsFifo',
    ]);
  });

  it('prices the palette at the default tier and deployment, never $0', () => {
    const row = (variant: string) => loaded.palettePrices.find((p) => p.variant === variant);
    expect(row('rdbms.postgres')).toMatchObject({
      tier: 'sql.small',
      monthlyMicroUsd: 94900000,
      basis: '730 h, 1 instance, Multi-AZ instance (2 × chart line), storage, backups excluded',
      sources: [{ priceId: 'chart.sql.small', origin: 'organiser_chart', chartId: 'sql.small' }],
    });
    expect(row('loadBalancer.alb')?.monthlyMicroUsd).toBe(45630000);
    expect(row('apiGateway.http')).toMatchObject({
      tier: null,
      monthlyMicroUsd: null,
      basis: 'usage-priced: $1.00 per 1M HTTP requests',
    });
    expect(loaded.palettePrices.every((p) => p.monthlyMicroUsd !== 0)).toBe(true);
  });

  it('reports a missing default-tier price instead of pricing it', () => {
    const raw = defaultRawBundles();
    const pricing = {
      ...raw.pricing,
      prices: raw.pricing.prices.filter((p) => p.priceId !== 'chart.compute.medium'),
    };
    const result = loadBundles({ ...raw, pricing });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.palettePrices.find((p) => p.variant === 'compute.fargate')).toMatchObject({
      monthlyMicroUsd: null,
      missingPriceIds: ['chart.compute.medium'],
    });
    expect(result.selectable['compute.fargate']?.reason).toMatch(/chart\.compute\.medium/);
  });

  it('rejects broken references and invalid files with readable issues', () => {
    const raw = defaultRawBundles();
    const broken: RawBundles = {
      ...raw,
      catalog: {
        ...raw.catalog,
        tiers: [...raw.catalog.tiers, { ...raw.catalog.tiers[0]!, variant: 'ghost.variant' }],
      },
    };
    const result = loadBundles(broken);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.issues.join('\n')).toMatch(/unknown variant/);

    const invalid = loadBundles({ ...raw, pricing: { ...raw.pricing, currency: 'EUR' as 'USD' } });
    expect(!invalid.ok && invalid.issues[0]).toMatch(/^pricing\.currency/);
  });

  it('builds the catalog route body with selectable flags', () => {
    const withP2 = withP2Variant('cdn.cloudfront');
    const body = catalogResponse(withP2);
    const p2 = body.variants.find((v) => v.id === 'cdn.cloudfront');
    expect(p2).toMatchObject({ selectable: false, unselectableReason: expect.any(String) });
    expect(body.variants.find((v) => v.id === 'loadBalancer.alb')).toMatchObject({
      selectable: true,
    });
    expect(body.digest).toBe(withP2.bundles.catalog.digest);
  });
});

describe('config schema', () => {
  const schema = parseConfigSchema({
    type: 'object',
    properties: {
      replicas: { type: 'integer', title: 'Replicas', minimum: 1, maximum: 10 },
      hitRatio: { type: 'number', title: 'Hit ratio', minimum: 0, maximum: 1 },
      policy: { type: 'string', title: 'Policy', enum: ['a', 'b'] },
      proxy: { type: 'boolean', title: 'Proxy' },
    },
    required: ['replicas'],
    additionalProperties: false,
  });
  if (typeof schema === 'string') throw new Error(schema);

  it('accepts a valid config and reports each invalid field', () => {
    expect(
      validateConfig(schema, { replicas: 2, hitRatio: 0.5, policy: 'a', proxy: true }),
    ).toEqual([]);
    expect(
      validateConfig(schema, { replicas: 1.5, hitRatio: 2, policy: 'c', proxy: 'yes', extra: 1 }),
    ).toEqual([
      { field: 'replicas', message: 'Replicas must be a whole number' },
      { field: 'hitRatio', message: 'Hit ratio must be at most 1' },
      { field: 'policy', message: 'Policy must be one of a, b' },
      { field: 'proxy', message: 'Proxy must be on or off' },
      { field: 'extra', message: 'Unknown setting "extra"' },
    ]);
  });

  it('requires required fields unless partial', () => {
    expect(validateConfig(schema, {})).toEqual([
      { field: 'replicas', message: 'Replicas is required' },
    ]);
    expect(validateConfig(schema, {}, { partial: true })).toEqual([]);
  });

  it('rejects unsupported schema shapes', () => {
    expect(parseConfigSchema({ type: 'array' })).toMatch(/type: "object"/);
    expect(
      parseConfigSchema({ type: 'object', properties: { x: { type: 'object', title: 'X' } } }),
    ).toMatch(/unsupported type/);
  });
});
