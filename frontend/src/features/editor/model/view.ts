import type { Regime } from '@systemcraft/domain';
import { create } from 'zustand';
import type { DockTab } from '@/features/results';

// Transient view state: never saved, never in undo history.

export type InspectorTab = 'overview' | 'node' | 'edge';

interface ViewState {
  regime: Regime;
  highlightedPath: string | null;
  /** What an assumption under the pointer is about; the canvas lights it and dims the rest. */
  spotlight: { nodeIds: string[]; edgeIds: string[] } | null;
  dockOpen: boolean;
  dockTab: DockTab;
  shortcutsOpen: boolean;
  commandOpen: boolean;
  historyOpen: boolean;
  paletteOpen: boolean;
  inspectorOpen: boolean;
  set: (patch: Partial<Omit<ViewState, 'set'>>) => void;
}

export const useView = create<ViewState>((set) => ({
  regime: 'baseline',
  highlightedPath: null,
  spotlight: null,
  // The results dock starts collapsed on short screens so the canvas keeps most of the height.
  dockOpen: typeof window === 'undefined' || window.innerHeight >= 1000,
  dockTab: 'cost',
  shortcutsOpen: false,
  commandOpen: false,
  historyOpen: false,
  paletteOpen: true,
  inspectorOpen: true,
  set: (patch) => set(patch),
}));
