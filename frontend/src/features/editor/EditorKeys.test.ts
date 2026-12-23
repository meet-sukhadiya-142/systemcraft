import { afterEach, describe, expect, it } from 'vitest';
import { ownsKeys } from './EditorKeys';

afterEach(() => {
  document.body.innerHTML = '';
});

const element = (html: string) => {
  document.body.innerHTML = html;
  return document.body.querySelector<HTMLElement>('[data-target]')!;
};

describe('r6: editor shortcuts stay out of controls', () => {
  it('lets the canvas take keys from a plain element or button', () => {
    expect(ownsKeys(element('<div data-target class="react-flow__pane"></div>'))).toBe(false);
    expect(ownsKeys(element('<button data-target>Fit</button>'))).toBe(false);
  });

  it('leaves Delete and letters to a focused size picker, menu item, switch or tab', () => {
    for (const html of [
      '<button data-target role="combobox">compute.small</button>',
      '<div role="menu"><div data-target role="menuitem">Rename</div></div>',
      '<button data-target role="switch"></button>',
      '<button data-target role="tab">Cost</button>',
      '<input data-target />',
      '<div data-target contenteditable="true"></div>',
    ]) {
      expect([html, ownsKeys(element(html))]).toEqual([html, true]);
    }
  });

  it('ignores the canvas keys while a list, menu or popover is open anywhere, but not for a tooltip', () => {
    const open = '<div data-radix-popper-content-wrapper><div role="listbox"></div></div>';
    expect(ownsKeys(element(`<div data-target></div>${open}`))).toBe(true);
    const tip = '<div data-radix-popper-content-wrapper><div role="tooltip">Fit</div></div>';
    expect(ownsKeys(element(`<div data-target></div>${tip}`))).toBe(false);
  });
});
