import type { PalettePrice } from '@systemcraft/domain';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useCallback, useId, useMemo, useState } from 'react';
import { errorMessage } from '../api/client';
import { useCapacity, useCatalog, useLatency } from '../api/queries';
import { indexCatalog } from '../canvas/connect';
import { addNode } from '../canvas/operations';
import { useProjectStore } from '../store/projectStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { buildPalette, capacityText, isDraggable, latencyText } from './groups';
import { PaletteItem } from './PaletteItem';
import { CatalogSearch, useSearchShortcut } from './search';

/** E2-D1-04: the catalog-driven palette (GET /api/catalog), grouped by family in catalog order. */
export function Palette() {
  const catalog = useCatalog();
  const capacity = useCapacity();
  const latency = useLatency();
  const frozen = useProjectStore((state) => state.sync.frozen);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const filterId = useId();

  const model = useMemo(
    () => (catalog.data ? buildPalette(catalog.data, query) : null),
    [catalog.data, query],
  );
  const prices = useMemo(
    () =>
      new Map<string, PalettePrice>(
        (catalog.data?.palettePrices ?? []).map((row) => [row.variant, row]),
      ),
    [catalog.data],
  );
  const index = useMemo(() => (catalog.data ? indexCatalog(catalog.data) : null), [catalog.data]);

  const add = useCallback(
    (variantId: string) => {
      if (index !== null) {
        addNode(index, variantId);
      }
    },
    [index],
  );
  const openSearch = useCallback(() => setSearchOpen(true), []);
  useSearchShortcut(openSearch);

  const toggle = (familyId: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(familyId)) next.delete(familyId);
      else next.add(familyId);
      return next;
    });

  const itemProps = (variant: Parameters<typeof isDraggable>[0]) => ({
    variant,
    price: prices.get(variant.id),
    capacity: capacityText(variant, capacity.data?.entries ?? []),
    latency: latencyText(variant, latency.data?.entries ?? []),
    draggable: isDraggable(variant),
    disabled: frozen,
    onAdd: add,
  });

  return (
    <aside aria-label="Component palette" className="flex w-72 shrink-0 flex-col border-r">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center">
          <h2 className="text-sm font-semibold">Components</h2>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-xs text-muted-foreground"
            onClick={openSearch}
            disabled={catalog.data === undefined}
          >
            <Search aria-hidden />
            ⌘K
          </Button>
        </div>
        <label htmlFor={filterId} className="sr-only">
          Filter components
        </label>
        <Input
          id={filterId}
          placeholder="Filter by name, family or ID"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {catalog.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading the catalog…
          </p>
        ) : catalog.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(catalog.error)}
          </p>
        ) : model === null ? null : (
          <>
            {model.groups.length === 0 && model.more.length === 0 ? (
              <p className="text-sm text-muted-foreground">No component matches “{query}”.</p>
            ) : null}
            {model.groups.map((group) => (
              <section key={group.group} aria-label={group.group} className="flex flex-col gap-1.5">
                <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {group.group}
                </h3>
                {group.families.map(({ family, levels }) => {
                  const open = !collapsed.has(family.id) || query.trim() !== '';
                  return (
                    <div
                      key={family.id}
                      className="flex flex-col gap-1"
                      data-testid={`palette-family-${family.id}`}
                    >
                      <button
                        type="button"
                        aria-expanded={open}
                        className="flex items-center gap-1 text-left text-sm font-medium"
                        onClick={() => toggle(family.id)}
                      >
                        {open ? (
                          <ChevronDown aria-hidden className="size-3.5" />
                        ) : (
                          <ChevronRight aria-hidden className="size-3.5" />
                        )}
                        {family.label}
                      </button>
                      {open
                        ? levels.map((level) => (
                            <div key={level.level} className="flex flex-col gap-1 pl-4">
                              <span className="text-[10px] text-muted-foreground">
                                {level.level} · {level.label}
                              </span>
                              {level.variants.map((variant) => (
                                <PaletteItem key={variant.id} {...itemProps(variant)} />
                              ))}
                            </div>
                          ))
                        : null}
                    </div>
                  );
                })}
              </section>
            ))}
            {model.more.length > 0 ? (
              <section aria-label="More (catalog only)" className="flex flex-col gap-1.5">
                <button
                  type="button"
                  aria-expanded={moreOpen}
                  className="flex items-center gap-1 text-left text-sm font-medium"
                  onClick={() => setMoreOpen((open) => !open)}
                >
                  {moreOpen ? (
                    <ChevronDown aria-hidden className="size-3.5" />
                  ) : (
                    <ChevronRight aria-hidden className="size-3.5" />
                  )}
                  More (catalog only) · {model.more.length}
                </button>
                {moreOpen
                  ? model.more.map(({ variant }) => (
                      <PaletteItem key={variant.id} {...itemProps(variant)} />
                    ))
                  : null}
              </section>
            ) : null}
          </>
        )}
      </div>
      {catalog.data ? (
        <CatalogSearch
          catalog={catalog.data}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          onAdd={add}
          disabled={frozen}
        />
      ) : null}
    </aside>
  );
}
