// Validates a node's `config` against its variant's `configSchema`: the small JSON Schema subset the
// catalog uses (an object of number, integer, boolean and string-enum fields). Pure; used by V1 in the
// engine and by the generated inspector forms, so both report the same messages.

export interface ConfigField {
  type: 'number' | 'integer' | 'boolean' | 'string';
  title: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  step?: number;
  unit?: string;
  enum?: string[];
  enumLabels?: string[];
}

export interface ConfigSchema {
  type: 'object';
  properties: Record<string, ConfigField>;
  required: string[];
  additionalProperties: false;
}

export interface ConfigIssue {
  field: string;
  message: string;
}

const FIELD_TYPES = new Set(['number', 'integer', 'boolean', 'string']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Narrows an authored `configSchema` to the supported subset, or explains why it is not. */
export function parseConfigSchema(raw: unknown): ConfigSchema | string {
  if (!isRecord(raw) || raw.type !== 'object' || !isRecord(raw.properties)) {
    return 'configSchema must be { type: "object", properties }';
  }
  for (const [name, field] of Object.entries(raw.properties)) {
    if (!isRecord(field) || typeof field.type !== 'string' || !FIELD_TYPES.has(field.type)) {
      return `configSchema field "${name}" has an unsupported type`;
    }
    if (typeof field.title !== 'string') return `configSchema field "${name}" needs a title`;
    if (field.enum !== undefined) {
      if (field.type !== 'string' || !Array.isArray(field.enum) || field.enum.length === 0) {
        return `configSchema field "${name}" has a bad enum`;
      }
      const labels = field.enumLabels;
      if (labels !== undefined && (!Array.isArray(labels) || labels.length !== field.enum.length)) {
        return `configSchema field "${name}" needs one label per enum value`;
      }
    }
  }
  const required = Array.isArray(raw.required) ? raw.required : [];
  if (!required.every((name) => typeof name === 'string' && name in (raw.properties as object))) {
    return 'configSchema.required names an unknown field';
  }
  return raw as unknown as ConfigSchema;
}

const describe = (value: unknown): string =>
  typeof value === 'string' ? `"${value}"` : (JSON.stringify(value) ?? String(value));

function fieldIssue(name: string, field: ConfigField, value: unknown): string | undefined {
  switch (field.type) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : `${field.title} must be on or off`;
    case 'string':
      if (typeof value !== 'string') return `${field.title} must be text`;
      if (field.enum && !field.enum.includes(value)) {
        return `${field.title} must be one of ${field.enum.join(', ')}`;
      }
      return undefined;
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return `${field.title} must be a number, got ${describe(value)}`;
      }
      if (field.type === 'integer' && !Number.isInteger(value)) {
        return `${field.title} must be a whole number`;
      }
      const unit = field.unit ? ` ${field.unit}` : '';
      if (field.minimum !== undefined && value < field.minimum) {
        return `${field.title} must be at least ${String(field.minimum)}${unit}`;
      }
      if (field.maximum !== undefined && value > field.maximum) {
        return `${field.title} must be at most ${String(field.maximum)}${unit}`;
      }
      return undefined;
    }
    default:
      return `Field "${name}" has an unsupported type`;
  }
}

/**
 * Every problem with `config`; an empty list means valid. Missing optional fields are fine. `partial` skips
 * the required check (variant defaults may leave a field for the user to fill in).
 */
export function validateConfig(
  schema: ConfigSchema,
  config: unknown,
  options: { partial?: boolean } = {},
): ConfigIssue[] {
  if (!isRecord(config)) return [{ field: '', message: 'Configuration must be an object' }];
  const issues: ConfigIssue[] = [];
  for (const name of options.partial ? [] : schema.required) {
    if (config[name] === undefined) {
      issues.push({
        field: name,
        message: `${schema.properties[name]?.title ?? name} is required`,
      });
    }
  }
  for (const [name, value] of Object.entries(config)) {
    const field = schema.properties[name];
    if (!field) {
      issues.push({ field: name, message: `Unknown setting "${name}"` });
      continue;
    }
    if (value === undefined) continue;
    const message = fieldIssue(name, field, value);
    if (message) issues.push({ field: name, message });
  }
  return issues;
}
