import { useReactFlow } from '@xyflow/react';
import { ChevronRight, Lock, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Kbd, Tooltip, cn } from '@/shared/ui';
import { VARIANT_MIME } from '../canvas/Canvas';
import { freeSpot, rightOf } from '../canvas/placement';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { fitAll, viewport } from '../canvas/viewport';
import { addVariant } from '../model/actions';
import { type CatalogVariant, priceHint } from '../model/catalog';
import { useCatalogIndex } from '../model/context';
import { familyIcon } from '../model/meta';
import { useEditor } from '../model/store';

export const PALETTE_SEARCH_ID = 'palette-search';

/** The component palette (EDT-04): grouped by family, searchable, drag or Enter to place. */
export function Palette() {
  const index = useCatalogIndex();
  const flow = useReactFlow();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const placed = useRef(0);

  const needle = query.trim().toLowerCase();
  const groups = useMemo(() => {
    if (!needle) return index.groups;
    return index.groups
      .map((g) => ({
        ...g,
        families: g.families
          .map((f) => ({
            ...f,
            variants: f.variants.filter((v) =>
              [v.label, v.id, f.family.label, g.group].some((text) =>
                text.toLowerCase().includes(needle),
              ),
            ),
          }))
          .filter((f) => f.variants.length > 0),
      }))
      .filter((g) => g.families.length > 0);
  }, [index, needle]);
  const firstMatch = groups[0]?.families.flatMap((f) => f.variants).find((v) => v.selectable);

  const place = (variant: CatalogVariant) => {
    const rect = document.querySelector('.react-flow')?.getBoundingClientRect();
    const nodes = flow.getNodes();
    const box = (n: (typeof nodes)[number]) => ({
      ...n.position,
      width: n.measured?.width ?? NODE_WIDTH,
      height: n.measured?.height ?? NODE_HEIGHT,
    });
    const occupied = nodes.map(box);
    // Continue the flow from a single selected component (the one just added); otherwise use the view.
    const selected = nodes.filter((n) => n.selected);
    const center =
      selected.length === 1
        ? rightOf(box(selected[0]!))
        : rect
          ? flow.screenToFlowPosition({
              x: rect.left + rect.width / 2,
              y: rect.top + rect.height / 2,
            })
          : { x: 0, y: 0 };
    const at = freeSpot(center, occupied, placed.current);
    placed.current += 1;
    const id = addVariant(index, variant.id, at);
    if (!id) return;
    toast.success(`Added ${variant.label}`, { duration: 1500 });
    if (!rect) return;
    const inView = () => {
      const topLeft = flow.screenToFlowPosition({ x: rect.left, y: rect.top });
      const bottomRight = flow.screenToFlowPosition({ x: rect.right, y: rect.bottom });
      return (
        at.x >= topLeft.x &&
        at.y >= topLeft.y &&
        at.x + NODE_WIDTH <= bottomRight.x &&
        at.y + NODE_HEIGHT <= bottomRight.y
      );
    };
    const reveal = () => {
      if (!inView()) {
        viewport.fitted = false;
        void flow.setCenter(at.x + NODE_WIDTH / 2, at.y + NODE_HEIGHT / 2, {
          zoom: flow.getZoom(),
          duration: 200,
        });
      }
    };
    if (inView()) return;
    // A view that still shows the whole design keeps doing so; the newest node is always revealed.
    if (viewport.fitted) {
      requestAnimationFrame(() => void fitAll(flow.fitView, 200).then(reveal));
    } else {
      reveal();
    }
  };

  const count = useEditor((s) => s.doc.nodes.length);

  return (
    <aside aria-label="Component palette" className="flex h-full min-h-0 flex-col">
      <div className="border-b border-line p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <input
            id={PALETTE_SEARCH_ID}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && firstMatch) {
                e.preventDefault();
                place(firstMatch);
              }
              if (e.key === 'Escape') {
                setQuery('');
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Search components"
            aria-label="Search components"
            className="h-8 w-full rounded-lg border border-line bg-tile pr-8 pl-8 text-[13px] text-text placeholder:text-subtle focus:border-accent focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Kbd className="absolute top-1/2 right-2 -translate-y-1/2">/</Kbd>
          )}
        </div>
        <p className="mt-2 text-[11px] text-subtle">
          {count === 0
            ? 'Drag onto the canvas or press Enter to place.'
            : `${count} on canvas · drag or click to add`}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {groups.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted">
            No component matches “{query}”.
          </p>
        )}
        {groups.map((group) => {
          const closed = !needle && collapsed[group.group];
          return (
            <section key={group.group} className="mb-1">
              <button
                type="button"
                aria-expanded={!closed}
                onClick={() => setCollapsed((c) => ({ ...c, [group.group]: !c[group.group] }))}
                className="flex w-full items-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-semibold tracking-wide text-subtle uppercase hover:text-text"
              >
                <ChevronRight
                  className={cn('h-3 w-3 transition-transform', !closed && 'rotate-90')}
                />
                {group.group}
              </button>
              {!closed && (
                <ul className="flex flex-col gap-0.5">
                  {group.families.flatMap(({ family, variants }) =>
                    variants.map((variant) => (
                      <PaletteItem
                        key={variant.id}
                        variant={variant}
                        familyId={family.id}
                        price={priceHint(index, variant.id)}
                        onPlace={place}
                      />
                    )),
                  )}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}

function PaletteItem({
  variant,
  familyId,
  price,
  onPlace,
}: {
  variant: CatalogVariant;
  familyId: string;
  price: string | null;
  onPlace: (variant: CatalogVariant) => void;
}) {
  const Icon = familyIcon(familyId);
  const disabled = !variant.selectable;
  const item = (
    <li>
      <button
        type="button"
        draggable={!disabled}
        aria-disabled={disabled}
        onDragStart={(e) => {
          e.dataTransfer.setData(VARIANT_MIME, variant.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => (disabled ? undefined : onPlace(variant))}
        className={cn(
          'group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent',
          disabled
            ? 'cursor-not-allowed opacity-50'
            : 'cursor-grab hover:bg-tile-hover active:cursor-grabbing',
        )}
        aria-label={`${variant.label}${disabled ? `, unavailable: ${variant.unselectableReason ?? 'not yet modelled'}` : `, ${price ?? ''}. Add to canvas`}`}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-tile text-accent group-hover:border-line-strong">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] leading-4 text-text">{variant.label}</span>
          <span className={cn('block text-[11px] leading-4 text-subtle', !disabled && 'truncate')}>
            {disabled ? (variant.unselectableReason ?? 'Not yet modelled') : (price ?? variant.id)}
          </span>
        </span>
        {disabled && <Lock className="h-3 w-3 shrink-0 text-subtle" aria-hidden />}
      </button>
    </li>
  );
  return disabled ? (
    <Tooltip
      side="right"
      content={
        variant.unselectableReason ?? 'This component is not modelled yet, so it cannot be priced.'
      }
    >
      {item}
    </Tooltip>
  ) : (
    item
  );
}
