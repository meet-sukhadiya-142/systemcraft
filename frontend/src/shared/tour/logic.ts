// Pure parts of the welcome tour: which step to show and where its card goes. Kept free of the DOM so they
// are unit-tested directly.

export interface TourStep {
  /** The `data-tour` value of the element to highlight; omitted for a centred welcome card. */
  target?: string;
  title: string;
  body: string;
}

export type Rect = { top: number; left: number; width: number; height: number };
export type Side = 'bottom' | 'top' | 'right' | 'left' | 'center';

/**
 * The nearest step at or after `from` (or before it when going back) whose target is on screen.
 * Steps without a target are always available. `null` means the tour has nothing left to show.
 */
export function nextAvailable(
  steps: readonly TourStep[],
  from: number,
  direction: 1 | -1,
  present: (target: string) => boolean,
): number | null {
  for (let i = from; i >= 0 && i < steps.length; i += direction) {
    const target = steps[i]!.target;
    if (!target || present(target)) return i;
  }
  return null;
}

const GAP = 12;
const MARGIN = 12;

/**
 * Places a card of `card` size next to `target` inside `viewport`: below, above, right or left,
 * whichever fits first, then clamped so it never leaves the screen. Without a target it is centred.
 */
export function placeCard(
  target: Rect | null,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number; side: Side } {
  const clampX = (x: number) =>
    Math.min(Math.max(MARGIN, x), Math.max(MARGIN, viewport.width - card.width - MARGIN));
  const clampY = (y: number) =>
    Math.min(Math.max(MARGIN, y), Math.max(MARGIN, viewport.height - card.height - MARGIN));
  if (!target)
    return {
      top: clampY((viewport.height - card.height) / 2),
      left: clampX((viewport.width - card.width) / 2),
      side: 'center',
    };
  const centreX = target.left + target.width / 2 - card.width / 2;
  const centreY = target.top + target.height / 2 - card.height / 2;
  const below = target.top + target.height + GAP;
  const above = target.top - GAP - card.height;
  const right = target.left + target.width + GAP;
  const left = target.left - GAP - card.width;
  if (below + card.height <= viewport.height - MARGIN)
    return { top: below, left: clampX(centreX), side: 'bottom' };
  if (above >= MARGIN) return { top: above, left: clampX(centreX), side: 'top' };
  if (right + card.width <= viewport.width - MARGIN)
    return { top: clampY(centreY), left: right, side: 'right' };
  if (left >= MARGIN) return { top: clampY(centreY), left, side: 'left' };
  // A target as large as the screen (the canvas on a phone): float the card over its lower part.
  return {
    top: clampY(viewport.height - card.height - MARGIN),
    left: clampX(centreX),
    side: 'center',
  };
}
