import { z } from 'zod';
import type { JsonSchema } from '@systemcraft/domain';

// V1 config checks run the variant's JSON Schema (catalog data, CONTRACTS §3.2) through Zod's converter, so the
// engine, the web forms and the catalog share one definition. Compiled schemas are cached per schema object.

const compiled = new WeakMap<JsonSchema, z.ZodType>();

function validatorOf(schema: JsonSchema): z.ZodType {
  let validator = compiled.get(schema);
  if (validator === undefined) {
    validator = z.fromJSONSchema(schema);
    compiled.set(schema, validator);
  }
  return validator;
}

export type ConfigProblem = { key: string | null; message: string };

export function configProblems(
  schema: JsonSchema,
  config: Record<string, unknown>,
): ConfigProblem[] {
  const result = validatorOf(schema).safeParse(config);
  if (result.success) {
    return [];
  }
  return result.error.issues.map((issue) => {
    const key =
      issue.code === 'unrecognized_keys'
        ? (issue.keys[0] ?? null)
        : issue.path.length > 0
          ? String(issue.path[0])
          : null;
    return { key, message: issue.message };
  });
}
