import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { getProjectState } from '../store/projectStore';
import { isEditableTarget } from '../store/useUndoShortcuts';
import { Button } from '../ui/button';
import type { CatalogIndex } from './connect';
import { deleteSelection, duplicateSelection, setEdgeMode } from './operations';

// E2-D1-02/03 shortcuts on the canvas. ⌘Z and ⇧⌘Z come from useUndoShortcuts.

export const SHORTCUTS: [string, string][] = [
  ['⌘Z / Ctrl+Z', 'Undo'],
  ['⇧⌘Z / Ctrl+Y', 'Redo'],
  ['Delete / Backspace', 'Delete the selection (a node takes its edges with it)'],
  ['⌘D / Ctrl+D', 'Duplicate the selected nodes'],
  ['S / A', 'Make the selected edge sync / async'],
  ['L', 'Tidy the layout, left to right (one undo step)'],
  ['F', 'Fit the diagram to the view'],
  ['?', 'Show or hide this help'],
];

type Handlers = {
  catalog: CatalogIndex | null;
  tidy: () => void;
  fitView: () => void;
  toggleHelp: () => void;
  closeHelp: () => void;
};

export function useCanvasShortcuts(handlers: Handlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || event.altKey || getProjectState().sync.frozen) {
        return;
      }
      const { catalog, tidy, fitView, toggleHelp, closeHelp } = latest.current;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key;
      if (command && key.toLowerCase() === 'd') {
        if (catalog !== null) {
          event.preventDefault();
          duplicateSelection(catalog);
        }
        return;
      }
      if (command) {
        return;
      }
      if (key === 'Delete' || key === 'Backspace') {
        if (deleteSelection()) {
          event.preventDefault();
        }
      } else if (key === 's' || key === 'a') {
        const { edgeIds } = getProjectState().selection;
        if (edgeIds.length > 0) {
          event.preventDefault();
          setEdgeMode(edgeIds, key === 's' ? 'sync' : 'async');
        }
      } else if (key === 'l') {
        tidy();
      } else if (key === 'f') {
        fitView();
      } else if (key === '?') {
        toggleHelp();
      } else if (key === 'Escape') {
        closeHelp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Keyboard shortcuts"
      className="absolute right-4 bottom-4 z-10 w-80 rounded-lg border bg-background p-4 shadow-lg"
    >
      <div className="mb-2 flex items-center">
        <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="contents">
            <dt className="font-mono">{keys}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
