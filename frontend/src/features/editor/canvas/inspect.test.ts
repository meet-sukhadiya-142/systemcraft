import { describe, expect, it } from 'vitest';
import { panelsOnItemClick } from './inspect';

// The right-hand inspector after it was closed, or while the AI panel holds its place: a click on a canvas
// item brings it back.

describe('clicking a component or connection', () => {
  it('opens the inspector when it was closed', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, false, false)).toEqual({
      view: { inspectorOpen: true },
      closeAssistant: false,
    });
  });

  it('closes the palette drawer on a narrow screen, one drawer at a time', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, false, true)).toEqual({
      view: { inspectorOpen: true, paletteOpen: false },
      closeAssistant: false,
    });
  });

  it('changes nothing when the inspector is already open', () => {
    expect(panelsOnItemClick({ inspectorOpen: true }, false, false)).toBeNull();
  });

  it('swaps the AI panel for the inspector, as the inspector toggle does', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, true, false)).toEqual({
      view: { inspectorOpen: true },
      closeAssistant: true,
    });
  });

  it('on a narrow screen leaves the AI panel to its own close button, as the toggle does', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, true, true)).toEqual({
      view: { inspectorOpen: true, paletteOpen: false },
      closeAssistant: false,
    });
  });
});
