// Clicking a component or a connection shows it in the inspector, also after the inspector was closed
// with its toggle. The AI panel takes the inspector's place on the right, so a click while it is open
// changes nothing; on a narrow screen the palette drawer closes, one drawer at a time.

export interface PanelState {
  inspectorOpen: boolean;
}

/** The view change a click on a canvas item makes, or null when the panels stay as they are. */
export function panelsOnItemClick(
  view: PanelState,
  assistantOpen: boolean,
  narrow: boolean,
): { inspectorOpen: true; paletteOpen?: false } | null {
  if (view.inspectorOpen || assistantOpen) return null;
  return narrow ? { inspectorOpen: true, paletteOpen: false } : { inspectorOpen: true };
}
