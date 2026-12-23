import { describe, expect, it } from 'vitest';
import { settledPositions } from './moves';

describe('settledPositions (arrow-key moves are saved)', () => {
  it('commits keyboard moves, which arrive with dragging false', () => {
    expect(
      settledPositions([
        { id: 'app-1', type: 'position', position: { x: 10, y: 20 }, dragging: false },
      ]),
    ).toEqual({ 'app-1': { x: 10, y: 20 } });
  });

  it('leaves positions in flight during a mouse drag to the overlay', () => {
    expect(
      settledPositions([
        { id: 'app-1', type: 'position', position: { x: 10, y: 20 }, dragging: true },
        { id: 'app-1', type: 'select', selected: true },
      ]),
    ).toBeNull();
  });
});
