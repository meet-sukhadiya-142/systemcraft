import { describe, expect, it } from 'vitest';
import { nextAvailable, placeCard, type TourStep } from './logic';

const steps: TourStep[] = [
  { title: 'Welcome', body: '' },
  { target: 'a', title: 'A', body: '' },
  { target: 'b', title: 'B', body: '' },
  { target: 'c', title: 'C', body: '' },
];
const viewport = { width: 1000, height: 800 };
const card = { width: 300, height: 160 };

describe('nextAvailable', () => {
  it('skips steps whose target is missing, in either direction', () => {
    const present = (t: string) => t !== 'b';
    expect(nextAvailable(steps, 2, 1, present)).toBe(3);
    expect(nextAvailable(steps, 2, -1, present)).toBe(1);
  });

  it('always shows a step without a target and ends when nothing is left', () => {
    expect(nextAvailable(steps, 0, 1, () => false)).toBe(0);
    expect(nextAvailable(steps, 1, 1, () => false)).toBeNull();
    expect(nextAvailable(steps, 4, 1, () => true)).toBeNull();
  });
});

describe('placeCard', () => {
  it('centres a card without a target', () => {
    expect(placeCard(null, card, viewport)).toEqual({ top: 320, left: 350, side: 'center' });
  });

  it('prefers below the target, centred on it', () => {
    const place = placeCard({ top: 100, left: 400, width: 200, height: 40 }, card, viewport);
    expect(place).toEqual({ top: 152, left: 350, side: 'bottom' });
  });

  it('goes above when there is no room below, and stays on screen at the edges', () => {
    const place = placeCard({ top: 700, left: 950, width: 40, height: 40 }, card, viewport);
    expect(place.side).toBe('top');
    expect(place.top).toBe(700 - 12 - 160);
    expect(place.left).toBe(1000 - 300 - 12);
  });

  it('uses the side when the target is as tall as the screen', () => {
    const place = placeCard({ top: 0, left: 0, width: 250, height: 800 }, card, viewport);
    expect(place).toEqual({ top: 320, left: 262, side: 'right' });
  });

  it('floats over a target that fills the screen', () => {
    const place = placeCard({ top: 0, left: 0, width: 1000, height: 800 }, card, viewport);
    expect(place).toEqual({ top: 800 - 160 - 12, left: 350, side: 'center' });
  });
});
