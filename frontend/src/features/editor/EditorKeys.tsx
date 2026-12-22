import { useReactFlow } from '@xyflow/react';
import { useEffect } from 'react';
import { tidy } from './canvas/Canvas';
import { FIT_VIEW } from './canvas/types';
import {
  deleteSelection,
  duplicateSelection,
  redo,
  selectAll,
  setSelectedEdgeMode,
  undo,
} from './model/commands';
import { useEditor } from './model/store';
import { useView } from './model/view';
import { PALETTE_SEARCH_ID } from './palette/Palette';
import { flush } from './sync/autosave';

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Editor-wide shortcuts. Text fields keep their own keys (including native undo). */
export function EditorKeys() {
  const flow = useReactFlow();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        void flush();
        return;
      }
      if (
        e.defaultPrevented ||
        typing(e.target) ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      )
        return;
      const view = useView.getState();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && key === 'd') {
        e.preventDefault();
        duplicateSelection();
      } else if (mod && key === 'a') {
        e.preventDefault();
        selectAll();
      } else if (mod || e.altKey) {
        return;
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
      } else if (e.key === 'Escape') {
        useEditor.getState().select({ nodes: [], edges: [] });
        view.set({ highlightedPath: null });
      } else if (e.key === '?') {
        e.preventDefault();
        view.set({ shortcutsOpen: true });
      } else if (e.key === '/') {
        e.preventDefault();
        if (useEditor.getState().readOnly) return;
        view.set({
          paletteOpen: true,
          ...(window.matchMedia('(max-width: 1023px)').matches ? { inspectorOpen: false } : {}),
        });
        requestAnimationFrame(() => document.getElementById(PALETTE_SEARCH_ID)?.focus());
      } else if (key === 'f') {
        void flow.fitView({ ...FIT_VIEW, duration: 250 });
      } else if (key === 'l') {
        void tidy(flow.fitView);
      } else if (key === 's' || key === 'a') {
        setSelectedEdgeMode(key === 's' ? 'sync' : 'async');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flow]);

  return null;
}
