import type { FitViewOptions } from '@xyflow/react';
import { FIT_VIEW } from './types';

/**
 * Whether the view still shows the whole design as last fitted. While it does, the canvas refits
 * when its size changes (the dock opens, the window resizes); once the user pans, zooms or focuses a
 * component, the view is theirs until they fit again. `compact` is set when the canvas is too small
 * for the minimap, so a fit only keeps clear of the toolbar.
 */
export const viewport = { fitted: true, compact: false };

export function fitOptions(duration = 250): FitViewOptions {
  return {
    ...FIT_VIEW,
    padding: { ...FIT_VIEW.padding, bottom: viewport.compact ? 64 : FIT_VIEW.padding.bottom },
    duration,
  };
}

export function fitAll(
  fitView: (options?: FitViewOptions) => Promise<boolean>,
  duration = 250,
): Promise<boolean> {
  viewport.fitted = true;
  return fitView(fitOptions(duration));
}
