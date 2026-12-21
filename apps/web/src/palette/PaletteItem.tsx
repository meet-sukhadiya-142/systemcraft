import type { CatalogVariant, PalettePrice } from '@systemcraft/domain';
import type { DragEvent, KeyboardEvent } from 'react';
import { familyIcon } from '../canvas/icons';
import { PALETTE_DRAG_TYPE } from '../canvas/dnd';
import { Badge } from '../ui/badge';
import { PalettePriceLink } from '../ui/MoneyLink';
import { cn } from '../ui/utils';
import { CAPABILITY_LEVELS } from './groups';

export type PaletteItemProps = {
  variant: CatalogVariant;
  price: PalettePrice | undefined;
  capacity: string | null;
  latency: string;
  draggable: boolean;
  disabled: boolean;
  onAdd: (variantId: string) => void;
};

/** One catalog variant: drag it to the canvas, or press Enter to place it (keyboard placement, A§6.14). */
export function PaletteItem({
  variant,
  price,
  capacity,
  latency,
  draggable,
  disabled,
  onAdd,
}: PaletteItemProps) {
  const Icon = familyIcon(variant.family);
  const interactive = draggable && !disabled;

  const onDragStart = (event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData(PALETTE_DRAG_TYPE, variant.id);
    event.dataTransfer.effectAllowed = 'copy';
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (interactive && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      onAdd(variant.id);
    }
  };

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `Add ${variant.label}` : undefined}
      aria-disabled={draggable && disabled ? true : undefined}
      draggable={interactive}
      onDragStart={interactive ? onDragStart : undefined}
      onKeyDown={onKeyDown}
      data-testid={`palette-item-${variant.id}`}
      data-draggable={interactive}
      className={cn(
        'flex flex-col gap-0.5 rounded-md border bg-card px-2 py-1.5 text-xs',
        interactive
          ? 'cursor-grab hover:border-primary focus-visible:ring-2 focus-visible:ring-ring'
          : 'opacity-80',
      )}
    >
      <div className="flex items-center gap-1.5">
        <Icon aria-hidden className="size-3.5 shrink-0 text-slate-600" />
        <span className="truncate text-sm font-medium">{variant.label}</span>
        <span
          className="ml-auto shrink-0 text-[10px] text-muted-foreground"
          title="Capability level"
        >
          {variant.capabilityLevel} · {CAPABILITY_LEVELS[variant.capabilityLevel]}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {variant.fixture === true ? (
          <Badge variant="warning" title="Labelled stub data until this entry is delivered">
            Fixture data
          </Badge>
        ) : null}
        {draggable ? null : <Badge variant="outline">{variant.priority}</Badge>}
        <span className="font-mono text-[10px] text-muted-foreground">{variant.id}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        {capacity === null ? null : <span>{capacity}</span>}
        <span>{latency}</span>
        <PalettePriceLink price={price} />
      </div>
    </div>
  );
}
