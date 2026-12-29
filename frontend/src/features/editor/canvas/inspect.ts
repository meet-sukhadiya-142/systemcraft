// Clicking a component or a connection shows it in the inspector, also after the inspector was closed
// with its toggle. The right side holds one panel at a time, so a click while the AI panel is open
// swaps it for the inspector, as the inspector toggle does (the AI panel keeps its state); on a narrow
// screen the palette drawer closes, one drawer at a time.

export interface PanelState {
  inspectorOpen: boolean;
}

export interface ItemClickChange {
  view: { inspectorOpen: true; paletteOpen?: false };
  closeAssistant: boolean;
}

/** The panel change a click on a canvas item makes, or null when the panels stay as they are. */
export function panelsOnItemClick(
  view: PanelState,
  assistantOpen: boolean,
  narrow: boolean,
): ItemClickChange | null {
  if (view.inspectorOpen) return null;
  return {
    view: narrow ? { inspectorOpen: true, paletteOpen: false } : { inspectorOpen: true },
    closeAssistant: assistantOpen && !narrow,
  };
}
