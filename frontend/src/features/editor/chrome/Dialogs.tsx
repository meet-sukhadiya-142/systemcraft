import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Dialog, Kbd } from '@/shared/ui';
import { useView } from '../model/view';
import { useEditor } from '../model/store';
import { useConflict } from '../sync/autosave';
import { modKey } from './EditorHeader';

const SHORTCUTS: { group: string; items: [ReactNode, string][] }[] = [
  {
    group: 'Edit',
    items: [
      [
        <>
          <Kbd>{modKey}</Kbd>
          <Kbd>Z</Kbd>
        </>,
        'Undo',
      ],
      [
        <>
          <Kbd>{modKey}</Kbd>
          <Kbd>⇧</Kbd>
          <Kbd>Z</Kbd>
        </>,
        'Redo',
      ],
      [
        <>
          <Kbd>{modKey}</Kbd>
          <Kbd>D</Kbd>
        </>,
        'Duplicate the selection',
      ],
      [
        <>
          <Kbd>Delete</Kbd>
        </>,
        'Delete the selection',
      ],
      [
        <>
          <Kbd>{modKey}</Kbd>
          <Kbd>A</Kbd>
        </>,
        'Select everything',
      ],
      [
        <>
          <Kbd>Esc</Kbd>
        </>,
        'Clear the selection',
      ],
    ],
  },
  {
    group: 'Canvas',
    items: [
      [
        <>
          <Kbd>F</Kbd>
        </>,
        'Fit the design to the screen',
      ],
      [
        <>
          <Kbd>L</Kbd>
        </>,
        'Tidy the layout',
      ],
      [
        <>
          <Kbd>Shift</Kbd> drag
        </>,
        'Select an area',
      ],
      [<>Drag a handle</>, 'Connect two components'],
      [
        <>
          <Kbd>S</Kbd> / <Kbd>A</Kbd>
        </>,
        'Make the selected connection sync or async',
      ],
    ],
  },
  {
    group: 'Find',
    items: [
      [
        <>
          <Kbd>{modKey}</Kbd>
          <Kbd>K</Kbd>
        </>,
        'Command palette',
      ],
      [
        <>
          <Kbd>/</Kbd>
        </>,
        'Search components',
      ],
      [
        <>
          <Kbd>Enter</Kbd>
        </>,
        'Add the first search result',
      ],
      [
        <>
          <Kbd>?</Kbd>
        </>,
        'Show this sheet',
      ],
    ],
  },
];

export function ShortcutsDialog() {
  const open = useView((s) => s.shortcutsOpen);
  const set = useView((s) => s.set);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => set({ shortcutsOpen: next })}
      title="Keyboard shortcuts"
      className="w-[min(92vw,560px)]"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        {SHORTCUTS.map((section) => (
          <section
            key={section.group}
            className={section.group === 'Edit' ? 'sm:row-span-2' : undefined}
          >
            <h3 className="mb-2 text-xs font-semibold text-muted">{section.group}</h3>
            <dl className="flex flex-col gap-1.5">
              {section.items.map(([keys, label]) => (
                <div key={label} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-muted">{label}</dt>
                  <dd className="flex items-center gap-1 text-xs text-text">{keys}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/** Asked only when someone else deleted a component or connection this draft changed. */
export function ConflictDialog() {
  const prompt = useConflict((s) => s.prompt);
  if (!prompt) return null;
  const names = prompt.conflicts.map((c) => c.label || c.id);
  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      dismissable={false}
      title="This design changed elsewhere"
      description="Your changes were merged with a newer version saved from another tab or session. One thing needs your decision."
    >
      <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning/8 p-3 text-sm text-text">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div>
          The other version deleted{' '}
          {names.length === 1 ? 'a component you changed' : `${names.length} items you changed`}:
          <ul className="mt-1.5 list-disc pl-4 text-muted">
            {names.map((name, i) => (
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => prompt.resolve('discard')}>
          Accept the deletion
        </Button>
        <Button variant="primary" onClick={() => prompt.resolve('keep')}>
          Keep my version
        </Button>
      </div>
    </Dialog>
  );
}

/** Leaving the editor while the last save failed (EDT-08): the changes are never dropped silently. */
export function UnsavedChangesDialog({
  choice,
}: {
  choice: { stay: () => void; retry: () => void; leave: () => void } | null;
}) {
  const reason = useEditor((s) => s.saveError);
  return (
    <Dialog
      open={choice !== null}
      onOpenChange={(next) => !next && choice?.stay()}
      title="Your changes are not saved"
      description="If you leave now, the changes since the last save are lost."
    >
      {reason && (
        <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning/8 p-3 text-sm text-text">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>{reason}</span>
        </div>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => choice?.leave()}>
          Leave without saving
        </Button>
        <Button variant="secondary" onClick={() => choice?.retry()}>
          Try again
        </Button>
        <Button variant="primary" onClick={() => choice?.stay()}>
          Stay
        </Button>
      </div>
    </Dialog>
  );
}
