import type { VersionListItem } from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Hourglass, OctagonAlert, RotateCcw, ServerCrash } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { isApiError } from '@/shared/api/client';
import { keys, useVersions } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { Badge, Button, EmptyState, Sheet, Skeleton, Spinner, cn } from '@/shared/ui';
import { useEditor } from '../model/store';
import { useView } from '../model/view';
import { restoreVersion } from '../sync/restore';

const ORIGIN: Record<VersionListItem['origin'], string> = {
  user: 'Edited',
  ai_draft: 'AI draft',
  reference_template: 'From a sample',
  ai_architect: 'AI architect',
  reviewer_fix: 'Review fix',
  import: 'Imported',
};

const STATE = {
  verified: { icon: CircleCheck, tone: 'text-healthy', label: 'Verified' },
  pending: { icon: Hourglass, tone: 'text-warning', label: 'Unverified' },
  invalid: { icon: OctagonAlert, tone: 'text-warning', label: 'Has issues' },
} as const;

const fullTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Version history (EDT-07): every save is a version; restoring one moves the head to it. */
export function HistoryPanel({ projectId }: { projectId: string }) {
  const open = useView((s) => s.historyOpen);
  const set = useView((s) => s.set);
  useEffect(() => () => useView.getState().set({ historyOpen: false }), []);
  return (
    <Sheet
      open={open}
      onOpenChange={(historyOpen) => set({ historyOpen })}
      title="Version history"
      description="Every save is a version. Restoring one makes it the current design; nothing is deleted."
    >
      {open && <VersionList projectId={projectId} onDone={() => set({ historyOpen: false })} />}
    </Sheet>
  );
}

function VersionList({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const client = useQueryClient();
  const versions = useVersions(projectId);
  const head = useEditor((s) => s.headVersionId);
  const readOnly = useEditor((s) => s.readOnly);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: keys.versions(projectId) });
    void client.invalidateQueries({ queryKey: keys.project(projectId) });
    void client.invalidateQueries({ queryKey: keys.projects });
  };

  const restore = async (versionId: string, label: string | null) => {
    setBusy(versionId);
    try {
      const previous = await restoreVersion(versionId);
      refresh();
      onDone();
      if (label === null) {
        toast.success('Restore undone');
        return;
      }
      toast.success(`Restored the version from ${label}`, {
        description: 'Your previous design is still in the history.',
        action: { label: 'Undo', onClick: () => void restore(previous, null) },
      });
    } catch (error) {
      refresh();
      toast.error('Could not restore that version', {
        description: isApiError(error, 'E_HEAD_CHANGED')
          ? 'Another tab or person changed the current version. The canvas now shows it; try again.'
          : error instanceof Error
            ? error.message
            : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  if (versions.isPending)
    return (
      <div className="space-y-2 p-4" aria-busy>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  if (versions.error)
    return (
      <EmptyState
        icon={<ServerCrash className="h-6 w-6" />}
        title="Could not load the history"
        className="py-16"
        action={
          <Button variant="secondary" onClick={() => void versions.refetch()}>
            Retry
          </Button>
        }
      >
        {versions.error.message}
      </EmptyState>
    );

  const items = versions.data.pages.flatMap((p) => p.versions);
  const oldest = versions.hasNextPage ? null : items.at(-1)?.versionId;
  return (
    <div className="p-3">
      <ol className="space-y-1" aria-label="Saved versions, newest first">
        {items.map((item) => {
          const current = item.versionId === head;
          const state = STATE[item.state];
          return (
            <li
              key={item.versionId}
              aria-current={current ? 'true' : undefined}
              className={cn(
                'group flex items-center gap-3 rounded-lg border px-3 py-2.5',
                current ? 'border-accent/40 bg-accent/8' : 'border-transparent hover:bg-tile',
              )}
            >
              <state.icon className={cn('h-4 w-4 shrink-0', state.tone)} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm text-text">
                  <span title={fullTime(item.createdAt)}>{relativeTime(item.createdAt)}</span>
                  {current && <Badge tone="accent">Current</Badge>}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {item.versionId === oldest ? 'Created' : ORIGIN[item.origin]} · {state.label}
                  {item.changeSummary ? ` · ${item.changeSummary}` : ''}
                </div>
              </div>
              {!current && !readOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void restore(item.versionId, relativeTime(item.createdAt))}
                  aria-label={`Restore the version from ${fullTime(item.createdAt)}`}
                  className="opacity-70 group-hover:opacity-100 focus-visible:opacity-100"
                >
                  {busy === item.versionId ? (
                    <Spinner className="h-3.5 w-3.5" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Restore
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {items.length === 1 && (
        <p className="px-3 pt-3 text-xs text-muted">
          Edits save automatically, and each save appears here.
        </p>
      )}
      {versions.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 w-full"
          disabled={versions.isFetchingNextPage}
          onClick={() => void versions.fetchNextPage()}
        >
          {versions.isFetchingNextPage ? (
            <Spinner className="h-3.5 w-3.5" />
          ) : (
            'Show older versions'
          )}
        </Button>
      )}
    </div>
  );
}
