import type { NodeSpec } from '@systemcraft/domain';
import { RotateCcw } from 'lucide-react';
import { Select, Tooltip } from '@/shared/ui';
import { type ConfigProperty, configProperties, effectiveConfig } from '../model/actions';
import type { CatalogVariant } from '../model/catalog';
import { useEditor } from '../model/store';
import { Field, NumberInput, Toggle } from './fields';

/** The node's settings, generated from the variant's JSON Schema (EDT-05). */
export function ConfigForm({
  node,
  variant,
}: {
  node: NodeSpec;
  variant: CatalogVariant | undefined;
}) {
  const updateNode = useEditor((s) => s.updateNode);
  // An autoscaled pool has a range instead of a count, so a fixed count would change nothing.
  const scaled = node.policies?.autoscaling !== undefined;
  const props = configProperties(variant).filter(([key]) => !(scaled && key === 'replicas'));
  if (props.length === 0)
    return <p className="text-xs text-subtle">This component has no settings.</p>;
  const config = effectiveConfig(variant, node);

  const set = (key: string, value: unknown) =>
    updateNode(node.id, (n) => void (n.config[key] = value));
  const reset = (key: string) => updateNode(node.id, (n) => void delete n.config[key]);

  return (
    <div className="flex flex-col gap-3.5">
      {props.map(([key, prop]) => {
        const id = `cfg-${node.id}-${key}`;
        const custom = key in node.config && variant?.defaults[key] !== node.config[key];
        return (
          <Field
            key={key}
            label={prop.title ?? key}
            hint={prop.description}
            htmlFor={id}
            aside={
              custom && key in (variant?.defaults ?? {}) ? (
                <Tooltip content={`Reset to the default (${String(variant?.defaults[key])})`}>
                  <button
                    type="button"
                    onClick={() => reset(key)}
                    aria-label={`Reset ${prop.title ?? key} to the default`}
                    className="rounded p-0.5 text-subtle hover:text-text"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </Tooltip>
              ) : null
            }
          >
            <ConfigInput
              id={id}
              prop={prop}
              label={prop.title ?? key}
              value={config[key]}
              onChange={(v) => set(key, v)}
            />
          </Field>
        );
      })}
    </div>
  );
}

function ConfigInput({
  id,
  prop,
  label,
  value,
  onChange,
}: {
  id: string;
  prop: ConfigProperty;
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  if (prop.type === 'boolean') {
    return (
      <div className="flex items-center gap-2">
        <Toggle id={id} label={label} checked={value === true} onChange={onChange} />
        <span className="text-xs text-muted">{value === true ? 'On' : 'Off'}</span>
      </div>
    );
  }
  if (prop.type === 'string' && prop.enum) {
    return (
      <Select
        id={id}
        size="sm"
        value={typeof value === 'string' ? value : undefined}
        onValueChange={onChange}
        aria-label={label}
        options={prop.enum.map((option, i) => ({
          value: option,
          label: prop.enumLabels?.[i] ?? option,
        }))}
      />
    );
  }
  if (prop.type === 'number' || prop.type === 'integer') {
    return (
      <NumberInput
        id={id}
        label={label}
        value={typeof value === 'number' ? value : undefined}
        placeholder="Not set"
        unit={prop.unit}
        rules={{ min: prop.minimum, max: prop.maximum, integer: prop.type === 'integer' }}
        onCommit={onChange}
      />
    );
  }
  return <p className="text-xs text-subtle">Unsupported setting</p>;
}
