import { create } from 'zustand';

// The run inspector's target ("Explain this number", RES-04). A preview number is explained by the worker;
// a stored run by the server, always the pinned run and never the live canvas.

export type InspectorTarget =
  | { source: 'preview'; pointer: string }
  | { source: 'run'; runId: string; pointer: string; vsRunId?: string };

interface InspectorState {
  target: InspectorTarget | null;
  /** Earlier targets, for Back after following an input to its own derivation. */
  history: InspectorTarget[];
  open: (target: InspectorTarget) => void;
  /** Follows a pointer within the same source (an input, a hop, a related value). */
  follow: (pointer: string) => void;
  back: () => void;
  close: () => void;
}

export const useInspector = create<InspectorState>((set, get) => ({
  target: null,
  history: [],
  open: (target) => set({ target, history: [] }),
  follow: (pointer) => {
    const { target, history } = get();
    if (!target || target.pointer === pointer) return;
    set({ target: { ...target, pointer }, history: [...history, target] });
  },
  back: () => {
    const { history } = get();
    const previous = history.at(-1);
    if (previous) set({ target: previous, history: history.slice(0, -1) });
  },
  close: () => set({ target: null, history: [] }),
}));

/** Opens the inspector on a number of the live preview. */
export const explainPreviewNumber = (pointer: string) =>
  useInspector.getState().open({ source: 'preview', pointer });

/** Opens the inspector on a stored run; with `vsRunId`, both runs side by side. */
export const explainRunNumber = (runId: string, pointer: string, vsRunId?: string) =>
  useInspector.getState().open({ source: 'run', runId, pointer, ...(vsRunId ? { vsRunId } : {}) });

/** The deep link the PDF and AI answers use (RES-FR-15). */
export function runLink(projectId: string, runId: string, pointer: string, vsRunId?: string) {
  const query = new URLSearchParams({ pointer });
  if (vsRunId) query.set('vs', vsRunId);
  return `/p/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}?${query}`;
}
