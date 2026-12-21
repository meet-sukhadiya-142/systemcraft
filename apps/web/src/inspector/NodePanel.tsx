import type { CatalogResponse, CapacityEntry, NodeSpec } from '@systemcraft/domain';
import { Trash } from 'lucide-react';
import { useMemo } from 'react';
import { familyIcon } from '../canvas/icons';
import { deleteElements } from '../canvas/operations';
import { Button } from '../ui/button';
import { LabelField } from './LabelField';
import { renameNode, setConfigValue, setTier } from './operations';
import { PendingSection } from './placeholders';
import { SchemaForm } from './SchemaForm';
import { TierSelect } from './TierSelect';
import { configIssues } from './validation';

/** A§6.5 node mode: label, type and variant, tier, the generated configuration form and the D2–D3 sections. */
export function NodePanel({
  node,
  catalog,
  capacity,
  disabled,
}: {
  node: NodeSpec;
  catalog: CatalogResponse;
  capacity: readonly CapacityEntry[];
  disabled: boolean;
}) {
  const variant = catalog.variants.find((item) => item.id === node.variant);
  const family = catalog.families.find((item) => item.id === node.type);
  const issues = useMemo(
    () => (variant === undefined ? new Map<string, string>() : configIssues(variant, node.config)),
    [variant, node.config],
  );
  const Icon = familyIcon(node.type);
  return (
    <div className="flex flex-col gap-4" aria-label={`Component ${node.label}`}>
      <div className="flex items-start gap-2">
        <Icon aria-hidden className="mt-0.5 size-4 text-slate-600" />
        <div className="flex flex-col">
          <span className="text-sm font-semibold">{family?.label ?? node.type}</span>
          <span className="text-xs text-muted-foreground">
            {variant?.label ?? node.variant} · <span className="font-mono">{node.id}</span>
          </span>
        </div>
      </div>
      <LabelField
        value={node.label}
        disabled={disabled}
        onCommit={(label) => renameNode(node.id, label)}
      />
      {variant === undefined ? (
        <p role="alert" className="text-sm text-destructive">
          E_UNKNOWN_VARIANT · {node.variant} is not in the catalog.
        </p>
      ) : (
        <>
          <TierSelect
            node={node}
            catalog={catalog}
            capacity={capacity}
            disabled={disabled}
            onCommit={(tier) => setTier(node.id, tier)}
          />
          <section aria-label="Configuration" className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold">Configuration</h3>
            <SchemaForm
              schema={variant.configSchema}
              value={node.config}
              defaults={variant.defaults}
              issues={issues}
              disabled={disabled}
              onCommit={(path, value) => setConfigValue(node.id, path, value)}
            />
          </section>
        </>
      )}
      <PendingSection title="Load" arrives="the preview engine lands (D2)" />
      <PendingSection title="Latency" arrives="the latency panel lands (D3)" />
      <PendingSection title="Cost" arrives="the cost panel lands (D3)" />
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={disabled}
        onClick={() => deleteElements([node.id], [])}
      >
        <Trash aria-hidden />
        Delete component
      </Button>
    </div>
  );
}
