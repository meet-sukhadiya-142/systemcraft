import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { TASK_IDS, TASK_OUTPUT_SCHEMA } from '../src/index.js';

// CONTRACTS §10 check 9 (module 09 LLM-01): every LLM task schema compiles with the pinned JSON Schema converter and
// carries no numeric metric, verdict, ranking or URL field. Models never calculate (A§10.1): every number reaches the
// user from an engine run through a claim, so a task schema has no number to fill in.

/** Words a property name may not contain (camelCase and snake_case split into words). */
const DENYLIST = new Set([
  'cost',
  'price',
  'usd',
  'budget',
  'rps',
  'throughput',
  'utilisation',
  'utilization',
  'latency',
  'ms',
  'percent',
  'ratio',
  'score',
  'verdict',
  'feasible',
  'feasibility',
  'rank',
  'ranking',
  'url',
  'uri',
  'href',
]);

const words = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

interface Walked {
  properties: string[];
  numericAt: string[];
}

function walk(node: unknown, path: string, out: Walked): Walked {
  if (Array.isArray(node)) {
    node.forEach((item, i) => walk(item, `${path}/${i}`, out));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const schema = node as Record<string, unknown>;
  const types = Array.isArray(schema['type']) ? schema['type'] : [schema['type']];
  if (types.includes('number') || types.includes('integer')) out.numericAt.push(path);
  const properties = schema['properties'];
  if (properties && typeof properties === 'object') {
    for (const [name, child] of Object.entries(properties)) {
      out.properties.push(name);
      walk(child, `${path}/${name}`, out);
    }
  }
  for (const [key, value] of Object.entries(schema)) {
    if (key !== 'properties') walk(value, `${path}/${key}`, out);
  }
  return out;
}

describe('check 9 · LLM task schemas', () => {
  it('has an output schema for every task', () => {
    expect(Object.keys(TASK_OUTPUT_SCHEMA).sort()).toEqual([...TASK_IDS].sort());
  });

  it('the denylist catches metric names and spares ordinary words', () => {
    expect(
      ['costMicroUsd', 'p95LatencyMs', 'source_url', 'verdict'].map((n) =>
        words(n).some((w) => DENYLIST.has(w)),
      ),
    ).toEqual([true, true, true, true]);
    expect(
      ['rationale', 'summary', 'claimIds', 'purpose'].some((n) =>
        words(n).some((w) => DENYLIST.has(w)),
      ),
    ).toBe(false);
  });

  it.each(TASK_IDS)('%s compiles to JSON Schema with no number and no denylisted field', (task) => {
    const json = z.toJSONSchema(TASK_OUTPUT_SCHEMA[task], { io: 'output' });
    const { properties, numericAt } = walk(json, '', { properties: [], numericAt: [] });
    expect(numericAt).toEqual([]);
    const denied = properties.filter((name) => words(name).some((word) => DENYLIST.has(word)));
    expect(denied).toEqual([]);
  });
});
