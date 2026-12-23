import { NODE_HEIGHT, NODE_WIDTH } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GAP = 32;
const RINGS = 6;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width + GAP &&
  b.x < a.x + a.width + GAP &&
  a.y < b.y + b.height + GAP &&
  b.y < a.y + a.height + GAP;

/**
 * The top-left corner for a new node: centred on `centre` if that is free, otherwise the nearest grid
 * slot around it that does not touch an existing node. Falls back to a small cascade when crowded.
 */
export function freeSpot(
  centre: { x: number; y: number },
  occupied: readonly Box[],
  fallback = 0,
): { x: number; y: number } {
  const origin = { x: centre.x - NODE_WIDTH / 2, y: centre.y - NODE_HEIGHT / 2 };
  const stepX = NODE_WIDTH + GAP;
  const stepY = NODE_HEIGHT + GAP;
  const slots: { x: number; y: number; d: number }[] = [];
  for (let dy = -RINGS; dy <= RINGS; dy++) {
    for (let dx = -RINGS; dx <= RINGS; dx++) {
      // Prefer spreading sideways (designs flow left to right), then down, then up.
      slots.push({
        x: dx,
        y: dy,
        d: dx * dx + dy * dy * 1.5 + (dx < 0 ? 0.2 : 0) + (dy < 0 ? 0.1 : 0),
      });
    }
  }
  slots.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  for (const slot of slots) {
    const box = {
      x: origin.x + slot.x * stepX,
      y: origin.y + slot.y * stepY,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
    if (!occupied.some((o) => overlaps(box, o))) return { x: box.x, y: box.y };
  }
  const offset = (fallback % 6) * 24;
  return { x: origin.x + offset, y: origin.y + offset };
}

/** The centre of the slot just right of `box` (tops aligned), where the next component in a flow goes. */
export const rightOf = (box: Box) => ({
  x: box.x + box.width + GAP + NODE_WIDTH / 2,
  y: box.y + NODE_HEIGHT / 2,
});

/**
 * How far to move a copied group so it touches nothing: the nearest free spot directly to the right
 * of the group, then below it, stepping further out until clear.
 */
export function freeShift(
  group: readonly Box[],
  occupied: readonly Box[],
): { x: number; y: number } {
  if (group.length === 0) return { x: 0, y: 0 };
  const left = Math.min(...group.map((b) => b.x));
  const top = Math.min(...group.map((b) => b.y));
  const width = Math.max(...group.map((b) => b.x + b.width)) - left + GAP;
  const height = Math.max(...group.map((b) => b.y + b.height)) - top + GAP;
  for (let k = 1; k <= 12; k++) {
    for (const shift of [
      { x: k * width, y: 0 },
      { x: 0, y: k * height },
    ]) {
      const moved = group.map((b) => ({ ...b, x: b.x + shift.x, y: b.y + shift.y }));
      if (!moved.some((m) => occupied.some((o) => overlaps(m, o)))) return shift;
    }
  }
  return { x: 40, y: 40 };
}
