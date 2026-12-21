import { CircleCheck, CircleX, Loader, Pencil, Redo2, Save, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { useMeta } from '../api/queries';
import { useProjectStore, type Badge } from '../store/projectStore';
import { resolveConflict, save, switchPricingSnapshot } from '../store/sync';
import { redo, undo } from '../store/undo';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

const BADGES: Record<Badge, { text: string; icon: ReactNode; className: string }> = {
  unsaved: {
    text: 'Unsaved changes',
    icon: <Pencil aria-hidden className="size-3.5" />,
    className: 'border-slate-300 bg-slate-50 text-slate-800',
  },
  saving: {
    text: 'Saving…',
    icon: <Loader aria-hidden className="size-3.5 motion-safe:animate-spin" />,
    className: 'border-slate-300 bg-slate-50 text-slate-800',
  },
  invalid: {
    text: 'Invalid',
    icon: <CircleX aria-hidden className="size-3.5" />,
    className: 'border-red-300 bg-red-50 text-red-900',
  },
  unverified: {
    text: 'Unverified',
    icon: <Loader aria-hidden className="size-3.5" />,
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  verified: {
    text: 'Verified',
    icon: <CircleCheck aria-hidden className="size-3.5" />,
    className: 'border-green-300 bg-green-50 text-green-900',
  },
};

/** The save state of the last acknowledged version, always as icon + text. */
export function SaveBadge({ badge }: { badge: Badge }) {
  const { text, icon, className } = BADGES[badge];
  return (
    <span
      role="status"
      aria-label={`Save state: ${text}`}
      data-testid="save-badge"
      data-badge={badge}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium',
        className,
      )}
    >
      {icon}
      {text}
    </span>
  );
}

/** Project name, save state, Save, Undo and Redo, plus conflicts and a failed leave (DEV-2 §3 steps 5 and 8). */
export function ProjectHeader({
  leave,
}: {
  leave: { target: string | null; retry: () => void; discardAndLeave: () => void };
}) {
  const sync = useProjectStore((state) => state.sync);
  const canUndo = useStore(useProjectStore.temporal, (state) => state.pastStates.length > 0);
  const canRedo = useStore(useProjectStore.temporal, (state) => state.futureStates.length > 0);
  const dirty = sync.clientRev > sync.ackedRev;
  const snapshot = useMeta().data?.versions.pricingSnapshot;

  return (
    <div className="flex flex-col border-b">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2">
        <h1 className="text-base font-semibold">{sync.projectName}</h1>
        <SaveBadge badge={sync.badge} />
        {sync.frozen ? (
          <span role="status" className="text-xs text-muted-foreground">
            Saving before switching…
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Undo"
            title="Undo (⌘Z)"
            disabled={!canUndo || sync.frozen}
            onClick={() => void undo()}
          >
            <Undo2 />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Redo"
            title="Redo (⇧⌘Z)"
            disabled={!canRedo || sync.frozen}
            onClick={() => void redo()}
          >
            <Redo2 />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!dirty || sync.saving || sync.frozen}
            onClick={() => void save()}
          >
            <Save aria-hidden />
            Save
          </Button>
        </div>
      </div>
      {sync.saveError !== null ? (
        <p role="alert" className="px-4 pb-2 text-sm text-destructive">
          {sync.saveError}
        </p>
      ) : null}
      {sync.bundleMissing && snapshot !== undefined ? (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-2 text-sm">
          <span>
            Autosave stopped: this build does not have the document&apos;s pricing snapshot.
          </span>
          <Button size="sm" variant="outline" onClick={() => switchPricingSnapshot(snapshot)}>
            Switch to {snapshot}
          </Button>
        </div>
      ) : null}
      {sync.notice !== null ? (
        <p role="status" className="px-4 pb-2 text-sm text-muted-foreground">
          {sync.notice}
        </p>
      ) : null}
      {sync.conflicts.length > 0 ? (
        <ul aria-label="Conflicts" className="flex flex-col gap-1 px-4 pb-2">
          {sync.conflicts.map((conflict) => (
            <li
              key={`${conflict.kind}:${conflict.id}`}
              className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm"
            >
              <span>{conflict.message}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => resolveConflict(conflict.id, 'keep')}
              >
                Keep mine
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => resolveConflict(conflict.id, 'discard')}
              >
                Discard mine
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {sync.leaveError !== null && leave.target !== null ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-4 pb-2 text-sm">
          <span className="text-destructive">{sync.leaveError}</span>
          <Button size="sm" variant="outline" onClick={leave.retry}>
            Retry
          </Button>
          <Button size="sm" variant="ghost" onClick={leave.discardAndLeave}>
            Discard and leave
          </Button>
        </div>
      ) : null}
    </div>
  );
}
