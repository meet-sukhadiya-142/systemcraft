import type { JsonSchema } from '@systemcraft/domain';
import { NumberField, SelectField, SwitchField, TextField, fieldLabel } from './fields';
import type { FieldIssues } from './validation';

// E2-D1-05: a form generated from the variant's JSON Schema (generated from Zod by z.toJSONSchema, GD-23): numbers
// with min/max/step and unit, enums as selects, booleans as switches, nested objects as sections.

type SchemaNode = {
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  properties?: Record<string, SchemaNode>;
  description?: string;
};

function typeOf(node: SchemaNode): string | undefined {
  return Array.isArray(node.type) ? node.type.find((type) => type !== 'null') : node.type;
}

function rangeHint(node: SchemaNode): string | undefined {
  const parts: string[] = [];
  if (node.minimum !== undefined) parts.push(`≥ ${node.minimum}`);
  if (node.exclusiveMinimum !== undefined) parts.push(`> ${node.exclusiveMinimum}`);
  if (node.maximum !== undefined) parts.push(`≤ ${node.maximum}`);
  if (node.exclusiveMaximum !== undefined) parts.push(`< ${node.exclusiveMaximum}`);
  return parts.length === 0 ? undefined : parts.join(', ');
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

type Props = {
  schema: JsonSchema;
  value: Record<string, unknown>;
  defaults: Record<string, unknown>;
  issues: FieldIssues;
  disabled?: boolean;
  onCommit: (path: string[], value: unknown) => void;
  path?: string[];
};

export function SchemaForm({
  schema,
  value,
  defaults,
  issues,
  disabled,
  onCommit,
  path = [],
}: Props) {
  const properties = (schema as SchemaNode).properties ?? {};
  return (
    <div className="flex flex-col gap-3">
      {Object.entries(properties).map(([key, node]) => {
        const fieldPath = [...path, key];
        const error = issues.get(fieldPath.join('/'));
        const current = value[key];
        const fallback = defaults[key];
        const { label, unit } = fieldLabel(key);
        const type = typeOf(node);
        if (node.enum !== undefined) {
          const options = node.enum.map((option) => ({
            value: String(option),
            label: String(option),
          }));
          return (
            <SelectField
              key={key}
              label={label}
              value={current === undefined ? undefined : String(current)}
              options={options}
              emptyLabel={fallback === undefined ? 'Not set' : `Default (${String(fallback)})`}
              error={error}
              disabled={disabled}
              onCommit={(next) => {
                const original = node.enum?.find((option) => String(option) === next);
                onCommit(fieldPath, next === undefined ? undefined : original);
              }}
            />
          );
        }
        if (type === 'number' || type === 'integer') {
          return (
            <NumberField
              key={key}
              label={label}
              unit={unit}
              value={typeof current === 'number' ? current : undefined}
              placeholder={typeof fallback === 'number' ? `default ${fallback}` : undefined}
              min={node.minimum ?? node.exclusiveMinimum}
              max={node.maximum ?? node.exclusiveMaximum}
              step={node.multipleOf ?? (type === 'integer' ? 1 : 'any')}
              hint={rangeHint(node)}
              error={error}
              disabled={disabled}
              onCommit={(next) => onCommit(fieldPath, next)}
            />
          );
        }
        if (type === 'boolean') {
          return (
            <SwitchField
              key={key}
              label={label}
              checked={(current ?? fallback) === true}
              error={error}
              disabled={disabled}
              onCommit={(next) => onCommit(fieldPath, next)}
            />
          );
        }
        if (type === 'object' && node.properties !== undefined) {
          return (
            <fieldset key={key} className="flex flex-col gap-3 rounded-md border p-3">
              <legend className="px-1 text-xs font-semibold">{label}</legend>
              <SchemaForm
                schema={node as JsonSchema}
                value={asRecord(current)}
                defaults={asRecord(fallback)}
                issues={issues}
                disabled={disabled ?? false}
                onCommit={onCommit}
                path={fieldPath}
              />
            </fieldset>
          );
        }
        if (type === 'string') {
          return (
            <TextField
              key={key}
              label={label}
              value={typeof current === 'string' ? current : undefined}
              placeholder={typeof fallback === 'string' ? fallback : undefined}
              error={error}
              disabled={disabled}
              onCommit={(next) => {
                onCommit(fieldPath, next === '' ? undefined : next);
                return null;
              }}
            />
          );
        }
        return (
          <p key={key} className="text-xs text-muted-foreground">
            {label}: {JSON.stringify(current ?? fallback ?? null)}
          </p>
        );
      })}
      {path.length === 0 && issues.get('') !== undefined ? (
        <p className="text-xs text-destructive">{issues.get('')}</p>
      ) : null}
    </div>
  );
}
