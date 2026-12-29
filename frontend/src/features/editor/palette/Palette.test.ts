import { describe, expect, it } from 'vitest';
import type { CatalogVariant } from '../model/catalog';
import { paletteItemLabel } from './Palette';

const variant = (extra: Partial<CatalogVariant> = {}) =>
  ({ label: 'File drops (batch)', selectable: true, ...extra }) as CatalogVariant;

describe('EDT-10: palette button names', () => {
  it('leaves out the price part when a component has no price hint', () => {
    expect(paletteItemLabel(variant(), null)).toBe('File drops (batch). Add to canvas');
  });

  it('reads the price hint when there is one', () => {
    expect(paletteItemLabel(variant({ label: 'Redis' }), 'from $12.41/mo')).toBe(
      'Redis, from $12.41/mo. Add to canvas',
    );
  });

  it('gives the reason for an unavailable component', () => {
    expect(
      paletteItemLabel(variant({ selectable: false, unselectableReason: 'not reviewed' }), null),
    ).toBe('File drops (batch), unavailable: not reviewed');
  });
});
