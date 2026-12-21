import {
  DOC_LIMITS,
  type CatalogVariant,
  type EdgeSpec,
  type JsonSchema,
} from '@systemcraft/domain';
import { z } from 'zod';

// E2-D1-05 client-side validation. Config values are checked against the variant's JSON Schema converted with Zod 4's
// z.fromJSONSchema, and edge fields against the CONTRACTS §3.1 rules. An invalid value is still stored, so the graph
// becomes invalid and the form keeps the user's value next to the error (E_CONFIG_RANGE, E_ROUTING).

export type FieldIssues = ReadonlyMap<string, string>;

const schemas = new WeakMap<JsonSchema, z.ZodType>();

function configSchemaOf(variant: CatalogVariant): z.ZodType | null {
  let schema = schemas.get(variant.configSchema);
  if (schema === undefined) {
    try {
      schema = z.fromJSONSchema(variant.configSchema as Parameters<typeof z.fromJSONSchema>[0]);
    } catch {
      return null;
    }
    schemas.set(variant.configSchema, schema);
  }
  return schema;
}

/** Issues keyed by the field path ('replicas', 'autoscaling/min'); '' holds the form-level ones (unknown keys). */
export function configIssues(
  variant: CatalogVariant,
  config: Record<string, unknown>,
): FieldIssues {
  const schema = configSchemaOf(variant);
  const issues = new Map<string, string>();
  if (schema === null) {
    return issues;
  }
  const result = schema.safeParse(config);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = issue.path.map(String).join('/');
      if (!issues.has(key)) {
        issues.set(key, `E_CONFIG_RANGE · ${issue.message}`);
      }
    }
  }
  return issues;
}

function check(issues: Map<string, string>, field: string, ok: boolean, message: string): void {
  if (!ok && !issues.has(field)) {
    issues.set(field, message);
  }
}

/** CONTRACTS §3.1 edge rules: weight ≥ 0; share and failure rate in [0, 1]; retries an integer 0–10; calls in (0, 100]. */
export function edgeFieldIssues(edge: EdgeSpec): FieldIssues {
  const issues = new Map<string, string>();
  const { maxRetriesMax, callsPerRequestMax } = DOC_LIMITS.edge;
  if (edge.weight !== undefined) {
    check(issues, 'weight', edge.weight >= 0, 'E_ROUTING · the weight must be 0 or more');
  }
  for (const side of ['read', 'write'] as const) {
    const share = edge.share?.[side];
    if (share !== undefined) {
      check(
        issues,
        `share/${side}`,
        share >= 0 && share <= 1,
        'E_ROUTING · a share is between 0 and 1',
      );
    }
  }
  if (edge.retry !== undefined) {
    const { maxRetries, failureRate } = edge.retry;
    check(
      issues,
      'retry/maxRetries',
      Number.isInteger(maxRetries) && maxRetries >= 0 && maxRetries <= maxRetriesMax,
      `E_CONFIG_RANGE · retries are a whole number from 0 to ${maxRetriesMax}`,
    );
    check(
      issues,
      'retry/failureRate',
      failureRate >= 0 && failureRate <= 1,
      'E_ROUTING · the failure rate is between 0 and 1',
    );
  }
  if (edge.callsPerRequest !== undefined) {
    check(
      issues,
      'callsPerRequest',
      edge.callsPerRequest > 0 && edge.callsPerRequest <= callsPerRequestMax,
      `E_CONFIG_RANGE · calls per request are more than 0 and at most ${callsPerRequestMax}`,
    );
  }
  return issues;
}
