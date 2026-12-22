import { Cpu } from 'lucide-react';
import { usePreview } from '@/features/results';
import { plural, usdShort } from '@/shared/format';
import { Spinner } from '@/shared/ui';
import { useEditor } from '../model/store';
import { SaveStatus } from './SaveStatus';

export function StatusBar() {
  const nodes = useEditor((s) => s.doc.nodes.length);
  const edges = useEditor((s) => s.doc.edges.length);
  const selected = useEditor((s) => s.selection.nodes.length + s.selection.edges.length);
  const result = usePreview((s) => s.result);
  const status = usePreview((s) => s.status);
  const took = usePreview((s) => s.ms);
  const cost =
    result?.valid && result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;

  return (
    <footer className="flex h-8 shrink-0 items-center gap-3 border-t whitespace-nowrap sm:gap-4 border-line bg-surface px-3 text-[11px] text-muted">
      <span>{plural(nodes, 'component')}</span>
      <span className="hidden sm:inline">{plural(edges, 'connection')}</span>
      {selected > 0 && <span className="hidden text-text sm:inline">{selected} selected</span>}
      <span className="ml-auto hidden items-center gap-1.5 sm:flex" aria-live="polite">
        {status === 'running' || status === 'loading' ? (
          <Spinner className="h-3 w-3" />
        ) : (
          <Cpu className="h-3 w-3" />
        )}
        {status === 'loading'
          ? 'Starting the engine…'
          : status === 'error'
            ? 'Engine error'
            : took !== null
              ? `Computed in ${took < 10 ? took.toFixed(1) : Math.round(took)} ms`
              : 'Engine ready'}
      </span>
      <div className="ml-auto flex items-center gap-3 sm:ml-0">
        {cost !== null && (
          <span className="font-mono text-text tabular-nums">{usdShort(cost)}/mo</span>
        )}
        <SaveStatus className="h-6 sm:hidden" />
      </div>
    </footer>
  );
}
