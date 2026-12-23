import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { cn } from '@/shared/ui';

// One generic sortable table for the engine reference (RES-06).

export interface Column<T> {
  id: string;
  header: ReactNode;
  /** The sort key; strings sort naturally, numbers numerically, missing values last. */
  value: (row: T) => string | number | undefined;
  render?: (row: T) => ReactNode;
  className?: string;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function compare(a: string | number | undefined, b: string | number | undefined) {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

export function SortableTable<T>({
  rows,
  columns,
  rowKey,
  label,
  initialSort,
}: {
  rows: readonly T[];
  columns: Column<T>[];
  rowKey: (row: T, index: number) => string;
  label: string;
  initialSort?: string;
}) {
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(
    initialSort ? { id: initialSort, dir: 1 } : null,
  );
  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.id === sort.id);
    if (!column || !sort) return rows;
    return [...rows].sort((a, b) => {
      const order = compare(column.value(a), column.value(b));
      return order === 0 ? 0 : sort.dir * order;
    });
  }, [rows, columns, sort]);

  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-left text-xs" aria-label={label}>
        <thead className="bg-tile text-subtle">
          <tr>
            {columns.map((column) => {
              const active = sort?.id === column.id;
              const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                  className={cn('px-3 py-2 font-medium whitespace-nowrap', column.className)}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort(
                        active
                          ? { id: column.id, dir: sort.dir === 1 ? -1 : 1 }
                          : { id: column.id, dir: 1 },
                      )
                    }
                    className="inline-flex items-center gap-1 rounded outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {column.header}
                    <Icon className={cn('size-3', !active && 'opacity-40')} aria-hidden />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => (
            <tr key={rowKey(row, index)} className="border-t border-line/60 align-top">
              {columns.map((column) => (
                <td key={column.id} className={cn('px-3 py-1.5 text-text', column.className)}>
                  {column.render ? column.render(row) : (column.value(row) ?? '—')}
                </td>
              ))}
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-4 text-center text-muted">
                No rows match.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
