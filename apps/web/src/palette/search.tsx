import type { CatalogResponse } from '@systemcraft/domain';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';
import { isDraggable, matchesQuery } from './groups';

/** ⌘K / Ctrl+K opens the catalog search. */
export function useSearchShortcut(open: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);
}

/** Search over label, family and variant ID; Enter places the highlighted variant on the canvas. */
export function CatalogSearch({
  catalog,
  open,
  onOpenChange,
  onAdd,
  disabled,
}: {
  catalog: CatalogResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (variantId: string) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const families = useMemo(
    () => new Map(catalog.families.map((family) => [family.id, family])),
    [catalog],
  );
  const results = useMemo(
    () =>
      catalog.variants.filter((variant) =>
        matchesQuery(variant, families.get(variant.family), query),
      ),
    [catalog, families, query],
  );

  const choose = (index: number) => {
    const variant = results[index];
    if (variant !== undefined && isDraggable(variant) && !disabled) {
      onAdd(variant.id);
      onOpenChange(false);
      setQuery('');
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(results.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Search the catalog</DialogTitle>
        <DialogDescription>
          Label, family or variant ID. Enter places the component.
        </DialogDescription>
        <Input
          autoFocus
          aria-label="Search components"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul role="listbox" aria-label="Matching components" className="max-h-72 overflow-y-auto">
          {results.map((variant, index) => {
            const draggable = isDraggable(variant);
            return (
              <li
                key={variant.id}
                role="option"
                aria-selected={index === active}
                aria-disabled={!draggable || disabled}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(index)}
                className={cn(
                  'flex items-center gap-2 rounded px-2 py-1 text-sm',
                  index === active && 'bg-accent',
                  draggable ? 'cursor-pointer' : 'text-muted-foreground',
                )}
              >
                <span>{variant.label}</span>
                <span className="font-mono text-xs text-muted-foreground">{variant.id}</span>
                {draggable ? null : (
                  <span className="ml-auto text-xs">catalog only · {variant.priority}</span>
                )}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
