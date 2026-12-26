import { describe, expect, it } from 'vitest';
import { panelsOnItemClick } from './inspect';

// The right-hand inspector after it was closed: a click on a canvas item brings it back.

describe('clicking a component or connection', () => {
  it('opens the inspector when it was closed', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, false, false)).toEqual({
      inspectorOpen: true,
    });
  });

  it('closes the palette drawer on a narrow screen, one drawer at a time', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, false, true)).toEqual({
      inspectorOpen: true,
      paletteOpen: false,
    });
  });

  it('changes nothing when the inspector is already open', () => {
    expect(panelsOnItemClick({ inspectorOpen: true }, false, false)).toBeNull();
  });

  it('leaves the AI panel in place when it is open on the right', () => {
    expect(panelsOnItemClick({ inspectorOpen: false }, true, false)).toBeNull();
  });
});
