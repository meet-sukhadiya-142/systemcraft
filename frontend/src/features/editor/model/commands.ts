import { toast } from 'sonner';
import { plural } from '@/shared/format';
import { type CatalogIndex, checkEdge } from './catalog';
import { duplicateSize, sizeProblem } from './limits';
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

/**
 * `S` / `A`: sets every selected connection to sync or async in one undo step. A connection whose rules
 * do not allow the mode is skipped with the reason, as the inspector disables it (V3).
 */
export function setSelectedEdgeMode(mode: 'sync' | 'async', index: CatalogIndex) {
  const { selection, doc, setDocField, readOnly } = useEditor.getState();
  if (readOnly) return;
  const ids = new Set(selection.edges);
  const node = (id: string) => doc.nodes.find((n) => n.id === id);
  const selected = doc.edges.filter((e) => ids.has(e.id) && e.mode !== mode);
  const allows = (edge: (typeof selected)[number]) => {
    const modes = checkEdge(index, node(edge.source), node(edge.target)).allowedModes;
    return modes.length === 0 || modes.includes(mode);
  };
  const changing = selected.filter(allows);
  const skipped = selected.filter((e) => !allows(e));
  const other = mode === 'sync' ? 'async' : 'sync';
  if (changing.length === 0) {
    if (skipped.length === 0) return;
    const only = skipped.length === 1 ? skipped[0]! : null;
    toast.warning(
      only
        ? `${node(only.source)?.label ?? only.source} → ${node(only.target)?.label ?? only.target} allows only ${other}`
        : `These ${skipped.length} connections allow only ${other}`,
    );
    return;
  }
  const changeIds = new Set(changing.map((e) => e.id));
  setDocField((d) => {
    for (const edge of d.edges) if (changeIds.has(edge.id)) edge.mode = mode;
  });
  toast(`${plural(changing.length, 'connection')} set to ${mode}`, {
    ...(skipped.length > 0
      ? {
          description: `${plural(skipped.length, 'connection')} skipped: only ${other} is allowed there.`,
        }
      : {}),
    action: { label: 'Undo', onClick: undo },
  });
}

/** Connects two components with the mode their rules give; a disallowed pair stays with a warning. */
export function connectNodes(index: CatalogIndex, sourceId: string, targetId: string) {
  const state = useEditor.getState();
  if (state.readOnly) return;
  const source = state.doc.nodes.find((n) => n.id === sourceId);
  const target = state.doc.nodes.find((n) => n.id === targetId);
  if (!source || !target) return;
  const tooLarge = sizeProblem(state.doc, 0, 1);
  if (tooLarge) {
    toast.error(tooLarge, { description: 'Remove a connection before you add another.' });
    return;
  }
  const check = checkEdge(index, source, target);
  state.connect(source.id, target.id, check.mode);
  if (!check.ok) {
    toast.warning(`${source.label} → ${target.label} is not an allowed connection`, {
      description: 'It stays on the canvas so you can fix it; the engine reports it as an issue.',
    });
  }
}

export function duplicateSelection() {
  const { selection, doc, readOnly, duplicateSelection: duplicate } = useEditor.getState();
  if (selection.nodes.length === 0 || readOnly) return;
  const size = duplicateSize(
    doc,
    selection.nodes.filter((id) => doc.nodes.some((n) => n.id === id)),
  );
  const tooLarge = sizeProblem(doc, size.nodes, size.edges);
  if (tooLarge) {
    toast.error(tooLarge, {
      description: `Duplicating would add ${plural(size.nodes, 'component')} and ${plural(size.edges, 'connection')}. Remove some first, or select fewer.`,
    });
    return;
  }
  duplicate();
}

export function selectAll() {
  const { doc, select } = useEditor.getState();
  select({ nodes: doc.nodes.map((n) => n.id), edges: doc.edges.map((e) => e.id) });
}

export { redo, undo };
