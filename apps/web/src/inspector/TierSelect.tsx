import type { CatalogResponse, CapacityEntry, NodeSpec } from '@systemcraft/domain';
import { PalettePriceLink } from '../ui/MoneyLink';
import { SelectField } from './fields';

function capacityOf(
  entries: readonly CapacityEntry[],
  variant: string,
  tier: string,
): string | null {
  const entry = entries.find((item) => item.variant === variant && item.tier === tier);
  return entry?.value === undefined ? null : `${entry.value.toLocaleString('en-US')} ${entry.unit}`;
}

/** The variant's tiers with vCPU, memory and per-instance capacity, and the price link where the palette has it. */
export function TierSelect({
  node,
  catalog,
  capacity,
  disabled,
  onCommit,
}: {
  node: NodeSpec;
  catalog: CatalogResponse;
  capacity: readonly CapacityEntry[];
  disabled: boolean;
  onCommit: (tier: string) => void;
}) {
  const tiers = catalog.tiers.filter((tier) => tier.variant === node.variant);
  if (tiers.length === 0) {
    return null;
  }
  const options = tiers.map((tier) => {
    const parts = [tier.id];
    if (tier.vcpu !== undefined) parts.push(`${tier.vcpu} vCPU`);
    if (tier.memoryGB !== undefined) parts.push(`${tier.memoryGB} GB`);
    const perInstance = capacityOf(capacity, node.variant, tier.id);
    if (perInstance !== null) parts.push(perInstance);
    return { value: tier.id, label: parts.join(' · ') };
  });
  const price = catalog.palettePrices.find(
    (row) => row.variant === node.variant && row.tier === node.tier,
  );
  const known = tiers.some((tier) => tier.id === node.tier);
  return (
    <div className="flex flex-col gap-1">
      <SelectField
        label="Tier"
        value={node.tier}
        options={options}
        emptyLabel={node.tier === undefined ? 'No tier' : undefined}
        error={
          node.tier !== undefined && !known
            ? `E_CONFIG_RANGE · ${node.tier} is not a tier of ${node.variant}`
            : undefined
        }
        disabled={disabled}
        onCommit={(tier) => {
          if (tier !== undefined) onCommit(tier);
        }}
      />
      <p className="text-xs text-muted-foreground">
        {price === undefined ? (
          'Priced in the cost panel once the preview engine lands'
        ) : (
          <PalettePriceLink price={price} />
        )}
      </p>
    </div>
  );
}
