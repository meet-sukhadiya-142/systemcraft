import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as domain from '../src/index.js';
import { LLM_OUTPUT_SCHEMAS, llmSchemaViolations, propertyNameTokens } from '../src/index.js';

// CONTRACTS §10 check 9 and GD-23: the pinned converter (Zod 4 z.toJSONSchema) compiles every LLM task schema, and
// no task schema lets a model author a metric, verdict, ranking or URL.
describe('LLM task schemas', () => {
  it.each(Object.entries(LLM_OUTPUT_SCHEMAS))(
    '%s compiles and passes the check 9 denylist',
    (_name, schema) => {
      for (const io of ['output', 'input'] as const) {
        const jsonSchema = z.toJSONSchema(schema, { io });
        expect(llmSchemaViolations(jsonSchema)).toEqual([]);
      }
    },
  );

  it('compiles AdvisorPlan with its nested union', () => {
    const json = JSON.stringify(z.toJSONSchema(LLM_OUTPUT_SCHEMAS.AdvisorPlan));
    expect(json).toMatch(/"(?:anyOf|oneOf)"/);
  });
});

describe('llmSchemaViolations', () => {
  it('flags metric names, numbers and URL formats anywhere in the schema', () => {
    const bad = z.strictObject({
      answer: z.string(),
      options: z.array(
        z.strictObject({ monthlyCostUsd: z.string(), sourceUrl: z.url(), rank: z.number().int() }),
      ),
    });
    const violations = llmSchemaViolations(z.toJSONSchema(bad));
    expect(violations.map(({ kind, at }) => `${kind} ${at}`).sort()).toEqual([
      'numeric_type /properties/options/items/properties/rank',
      'property_name /properties/options/items/properties/monthlyCostUsd',
      'property_name /properties/options/items/properties/rank',
      'property_name /properties/options/items/properties/sourceUrl',
      'url_format /properties/options/items/properties/sourceUrl',
    ]);
  });

  it('tokenises camelCase, plural acronyms and snake_case names', () => {
    expect(propertyNameTokens('p95LatencyMs')).toEqual(['p95', 'latency', 'ms']);
    expect(propertyNameTokens('sourceURLsList')).toEqual(['source', 'urls', 'list']);
    expect(propertyNameTokens('max_rps')).toEqual(['max', 'rps']);
  });

  it('matches plural forms of denied tokens', () => {
    const schema = z.strictObject({
      sourceURLs: z.array(z.string()),
      nodeLatencies: z.array(z.string()),
    });
    expect(llmSchemaViolations(z.toJSONSchema(schema)).map(({ detail }) => detail)).toEqual([
      '"sourceURLs" contains the denied token "urls"',
      '"nodeLatencies" contains the denied token "latencies"',
    ]);
  });

  it('walks unions, records and the keys of enum-keyed records', () => {
    const schema = z.strictObject({
      steps: z.array(
        z.union([z.strictObject({ tool: z.string() }), z.strictObject({ unitPrice: z.string() })]),
      ),
      params: z.record(z.string(), z.strictObject({ sourceLink: z.string() })),
      byMetric: z.record(z.enum(['latency', 'notes']), z.string()),
    });
    const violations = llmSchemaViolations(z.toJSONSchema(schema));
    expect(violations.map(({ at, detail }) => `${at} ${detail}`).sort()).toEqual([
      '/properties/byMetric/propertyNames "latency" contains the denied token "latency"',
      '/properties/params/additionalProperties/properties/sourceLink "sourceLink" contains the denied token "link"',
      '/properties/steps/items/anyOf/1/properties/unitPrice "unitPrice" contains the denied token "price"',
    ]);
  });

  it('denies verdict, recommendation and ranking names (D-01)', () => {
    const schema = z.strictObject({
      isFeasible: z.boolean(),
      healthy: z.boolean(),
      recommendation: z.string(),
      winnerOptionId: z.string(),
      bestOptionId: z.string(),
      preferredOptionId: z.string(),
      rankedOptionIds: z.array(z.string()),
    });
    expect(llmSchemaViolations(z.toJSONSchema(schema)).map(({ detail }) => detail)).toEqual([
      '"isFeasible" contains the denied token "feasible"',
      '"healthy" contains the denied token "healthy"',
      '"recommendation" contains the denied token "recommendation"',
      '"winnerOptionId" contains the denied token "winner"',
      '"bestOptionId" contains the denied token "best"',
      '"preferredOptionId" contains the denied token "preferred"',
      '"rankedOptionIds" contains the denied token "ranked"',
    ]);
  });
});

// OpenAPI readiness (E4-D1-05 generates docs/openapi.json from these through fastify-type-provider-zod).
describe('every exported schema', () => {
  const schemas = Object.entries(domain as Record<string, unknown>).filter(
    (entry): entry is [string, z.ZodType] => entry[1] instanceof z.ZodType,
  );

  it('is found', () => {
    expect(schemas.length).toBeGreaterThan(100);
  });

  it.each(schemas)('%s converts to JSON Schema for requests and responses', (_name, schema) => {
    expect(() => z.toJSONSchema(schema, { io: 'input' })).not.toThrow();
    expect(() => z.toJSONSchema(schema, { io: 'output' })).not.toThrow();
  });
});
