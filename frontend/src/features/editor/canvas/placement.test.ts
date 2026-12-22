import { describe, expect, it } from 'vitest';
import { freeShift, freeSpot, rightOf } from './placement';
import { NODE_HEIGHT, NODE_WIDTH } from './types';

const box = (x: number, y: number) => ({ x, y, width: NODE_WIDTH, height: NODE_HEIGHT });
const touches = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT;

describe('freeSpot', () => {
  it('centres the node on an empty canvas', () => {
    expect(freeSpot({ x: 0, y: 0 }, [])).toEqual({ x: -NODE_WIDTH / 2, y: -NODE_HEIGHT / 2 });
  });

  it('never places a node on top of existing ones', () => {
    const occupied = [box(-NODE_WIDTH / 2, -NODE_HEIGHT / 2)];
    for (let i = 0; i < 8; i++) {
      const at = freeSpot({ x: 0, y: 0 }, occupied);
      expect(occupied.some((o) => touches(at, o))).toBe(false);
      occupied.push(box(at.x, at.y));
    }
  });

  it('builds a left-to-right row when each node is placed right of the last', () => {
    const row = [box(0, 0)];
    for (let i = 0; i < 3; i++) {
      const at = freeSpot(rightOf(row.at(-1)!), row);
      row.push(box(at.x, at.y));
    }
    expect(row.map((b) => b.y)).toEqual([0, 0, 0, 0]);
    expect(row.every((b, i) => i === 0 || b.x > row[i - 1]!.x + NODE_WIDTH)).toBe(true);
  });
});

describe('freeShift', () => {
  it('moves a copied group beside itself when that is clear', () => {
    const group = [box(0, 0), box(300, 0)];
    expect(freeShift(group, group)).toEqual({ x: 300 + NODE_WIDTH + 32, y: 0 });
  });

  it('goes below when the right is taken', () => {
    const group = [box(0, 0)];
    expect(freeShift(group, [...group, box(NODE_WIDTH + 32, 0)])).toEqual({
      x: 0,
      y: NODE_HEIGHT + 32,
    });
  });
});
