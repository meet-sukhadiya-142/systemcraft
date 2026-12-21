// CONTRACTS §10 check 9: an LLM task schema carries no numeric metric, verdict, ranking or URL field. Models choose
// among IDs and quote text; every figure comes from the engine and every link from the catalogue or knowledge bundle.
// The helper walks the JSON Schema produced by the pinned converter (z.toJSONSchema, GD-23), so it checks exactly what
// the provider receives.

/**
 * Property-name tokens that would let a model author a metric, a verdict, a ranking, a recommendation or a link. A name
 * is denied when any of its camelCase, snake_case or kebab-case tokens, or a token's singular, is listed here.
 */
export const LLM_PROPERTY_DENYLIST: readonly string[] = [
  'cost',
  'price',
  'pricing',
  'usd',
  'budget',
  'rps',
  'qps',
  'tps',
  'throughput',
  'utilisation',
  'utilization',
  'rho',
  'latency',
  'headroom',
  'capacity',
  'margin',
  'verdict',
  'feasibility',
  'feasible',
  'infeasible',
  'healthy',
  'rank',
  'ranking',
  'ranked',
  'score',
  'recommendation',
  'recommended',
  'winner',
  'best',
  'preferred',
  'url',
  'uri',
  'href',
  'link',
];

const DENIED = new Set(LLM_PROPERTY_DENYLIST);
const URL_FORMATS = new Set(['uri', 'url', 'uri-reference', 'iri', 'iri-reference']);
const NUMERIC_TYPES = new Set(['number', 'integer']);

export type LlmSchemaViolation = {
  /** JSON Pointer into the JSON Schema document. */
  at: string;
  kind: 'property_name' | 'numeric_type' | 'url_format';
  detail: string;
};

/** Splits camelCase, PascalCase, snake_case and kebab-case names into lowercase tokens; `sourceURLs` → source, urls. */
export function propertyNameTokens(name: string): string[] {
  return name
    .replace(/([A-Z]{2,})s(?![a-z])/g, '$1S')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((token) => token.length > 0)
    .map((token) => token.toLowerCase());
}

function singular(token: string): string[] {
  if (token.endsWith('ies')) return [`${token.slice(0, -3)}y`];
  return token.endsWith('s') ? [token.slice(0, -1)] : [];
}

function deniedToken(name: string): string | undefined {
  return propertyNameTokens(name).find(
    (token) => DENIED.has(token) || singular(token).some((form) => DENIED.has(form)),
  );
}

function pointerToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkName(name: string, at: string, violations: LlmSchemaViolation[]): void {
  const token = deniedToken(name);
  if (token !== undefined) {
    violations.push({
      at,
      kind: 'property_name',
      detail: `"${name}" contains the denied token "${token}"`,
    });
  }
}

function walk(node: unknown, at: string, violations: LlmSchemaViolation[]): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => {
      walk(item, `${at}/${index}`, violations);
    });
    return;
  }
  if (!isRecord(node)) {
    return;
  }
  const types: unknown[] = Array.isArray(node.type) ? node.type : [node.type];
  for (const type of types) {
    if (typeof type === 'string' && NUMERIC_TYPES.has(type)) {
      violations.push({ at, kind: 'numeric_type', detail: `type ${type}` });
    }
  }
  if (typeof node.format === 'string' && URL_FORMATS.has(node.format)) {
    violations.push({ at, kind: 'url_format', detail: `format ${node.format}` });
  }
  const properties = node.properties;
  if (isRecord(properties)) {
    for (const name of Object.keys(properties)) {
      checkName(name, `${at}/properties/${pointerToken(name)}`, violations);
    }
  }
  // Record keys declared by an enum or a literal, z.record(z.enum([…]), …), are property names too.
  if (isRecord(node.propertyNames)) {
    const keys: unknown[] = Array.isArray(node.propertyNames.enum)
      ? node.propertyNames.enum
      : [node.propertyNames.const];
    for (const name of keys) {
      if (typeof name === 'string') {
        checkName(name, `${at}/propertyNames`, violations);
      }
    }
  }
  for (const [key, value] of Object.entries(node)) {
    walk(value, `${at}/${pointerToken(key)}`, violations);
  }
}

/** Every check 9 violation in a JSON Schema document; an empty list passes. */
export function llmSchemaViolations(jsonSchema: unknown): LlmSchemaViolation[] {
  const violations: LlmSchemaViolation[] = [];
  walk(jsonSchema, '', violations);
  return violations;
}
