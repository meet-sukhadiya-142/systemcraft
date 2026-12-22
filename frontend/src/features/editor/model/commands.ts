import { toast } from 'sonner';
import { plural } from '@/shared/format';
import { redo, undo, useEditor } from './store';

// User-level commands shared by the keyboard, the inspector and the canvas, each with its feedback.
// Viewers (read-only) get no change and no feedback.

export function deleteSelection() {
  const { selection, removeSelection, doc, readOnly } = useEditor.getState();
  if (readOnly) return;
  const count = selection.nodes.length + selection.edges.length;
  if (count === 0) return;
  const only =
    count === 1 && selection.nodes.length === 1
      ? doc.nodes.find((n) => n.id === selection.nodes[0])?.label
      : undefined;
  removeSelection();
  const parts = [
    selection.nodes.length ? plural(selection.nodes.length, 'component') : null,
    selection.edges.length ? plural(selection.edges.length, 'connection') : null,
  ].filter(Boolean);
  toast(only ? `Deleted ${only}` : `Deleted ${parts.join(' and ')}`, {
    action: { label: 'Undo', onClick: undo },
  });
}

/** `S` / `A`: sets every selected connection to sync or async in one undo step. */
export function setSelectedEdgeMode(mode: 'sync' | 'async') {
  const { selection, doc, setDocField, readOnly } = useEditor.getState();
  if (readOnly) return;
  const ids = new Set(selection.edges);
  const changing = doc.edges.filter((e) => ids.has(e.id) && e.mode !== mode);
  if (changing.length === 0) return;
  setDocField((d) => {
    for (const edge of d.edges) if (ids.has(edge.id)) edge.mode = mode;
  });
  toast(`${plural(changing.length, 'connection')} set to ${mode}`, {
    action: { label: 'Undo', onClick: undo },
  });
}

export function duplicateSelection() {
  const { selection, duplicateSelection: duplicate } = useEditor.getState();
  if (selection.nodes.length === 0) return;
  duplicate();
}

export function selectAll() {
  const { doc, select } = useEditor.getState();
  select({ nodes: doc.nodes.map((n) => n.id), edges: doc.edges.map((e) => e.id) });
}

export { redo, undo };
