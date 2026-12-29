import { useReactFlow } from '@xyflow/react';
import { useEffect } from 'react';
import { tidy } from './canvas/Canvas';
import { fitAll } from './canvas/viewport';
import {
  deleteSelection,
  duplicateSelection,
  redo,
  selectAll,
  setSelectedEdgeMode,
  undo,
} from './model/commands';
import { useCatalogIndex } from './model/context';
import { useEditor } from './model/store';
import { useView } from './model/view';
import { PALETTE_SEARCH_ID } from './palette/Palette';
import { flush } from './sync/autosave';

// Controls that own their keys: a focused size picker, menu, switch or tab must never let Delete remove
// the selection or a letter re-lay out the canvas.
const CONTROL_ROLES = [
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'switch',
  'checkbox',
  'radio',
  'slider',
  'spinbutton',
  'tab',
];
const CONTROL_SELECTOR = [
  ...CONTROL_ROLES.map((role) => `[role="${role}"]`),
  '[contenteditable=""]',
  '[contenteditable="true"]',
].join(',');
// Radix popovers, selects and menus render as dialog, listbox and menu; tooltips (also poppers) don't count.
const OPEN_LAYER_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]';

/** True when a keystroke belongs to a field, a control or an open overlay rather than the canvas. */
export function ownsKeys(target: EventTarget | null, doc: Document = document): boolean {
  if (doc.querySelector(OPEN_LAYER_SELECTOR)) return true;
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest(CONTROL_SELECTOR) !== null
  );
}

/** Editor-wide shortcuts. Text fields keep their own keys (including native undo). */
export function EditorKeys() {
  const flow = useReactFlow();
  const index = useCatalogIndex();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        void flush();
        return;
      }
      if (mod && key === 'k' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        const view = useView.getState();
        if (view.commandOpen || !document.querySelector('[role="dialog"], [role="alertdialog"]'))
          view.set({ commandOpen: !view.commandOpen });
        return;
      }
      if (e.defaultPrevented || ownsKeys(e.target)) return;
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
        void fitAll(flow.fitView);
      } else if (key === 'l') {
        void tidy(flow.fitView);
      } else if (key === 's' || key === 'a') {
        setSelectedEdgeMode(key === 's' ? 'sync' : 'async', index);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flow, index]);

  return null;
}
